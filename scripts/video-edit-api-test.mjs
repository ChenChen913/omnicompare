#!/usr/bin/env node
/**
 * 剪辑 API 端到端测试（需要已启动的 OmniCompare 服务与 FFmpeg）。
 *
 * 运行：
 *   bun run dev  # 或 node .next/standalone/server.js
 *   node scripts/video-edit-api-test.mjs [BASE_URL]
 *
 * 覆盖：自动生成片段、PATCH 持久化、显式拒绝 4K、创建导出任务、轮询进度、
 * 下载并校验 MP4（ffprobe 可用时）、原视频删除后的 missing 提示与导出拒绝。
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const FFMPEG = process.env.OMNI_FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.OMNI_FFPROBE_PATH || 'ffprobe';
const tmp = mkdtempSync(path.join(os.tmpdir(), 'omni-edit-api-'));

let passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  ✅ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ❌ ${name}${detail ? `\n       ${detail}` : ''}`);
  }
}
async function req(method, pathname, { json, form, raw } = {}) {
  const init = { method };
  if (json !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(json);
  } else if (form) init.body = form;
  const res = await fetch(`${BASE}${pathname}`, init);
  if (raw) return res;
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}
function run(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${bin} 失败：${r.stderr?.slice(-2000)}`);
  return r.stdout;
}
async function makeVideo(name, { seconds, audio }) {
  const out = path.join(tmp, name);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30`];
  if (audio) args.push('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000');
  args.push('-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
  if (audio) args.push('-c:a', 'aac', '-shortest');
  args.push(out);
  run(FFMPEG, args);
  return out;
}
async function upload(projectId, filePath, title) {
  const fd = new FormData();
  fd.append('file', new Blob([readFileSync(filePath)], { type: 'video/mp4' }), path.basename(filePath));
  fd.append('title', title);
  return req('POST', `/api/projects/${projectId}/items/upload`, { form: fd });
}
async function poll(projectId, jobId, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const r = await req('GET', `/api/projects/${projectId}/edit/export/${jobId}`);
    last = r.body?.job ?? null;
    if (last?.status === 'done' || last?.status === 'failed' || last?.status === 'cancelled') return last;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return last;
}

async function main() {
  console.log(`剪辑 API 测试 → ${BASE}\n临时目录：${tmp}`);
  let projectId = '';
  try {
    const health = await req('GET', '/api');
    check('服务可访问', health.status === 200);

    const create = await req('POST', '/api/projects', { json: { name: `剪辑 API 测试 ${Date.now()}` } });
    projectId = create.body?.id;
    check('创建测试项目', create.status === 201 && typeof projectId === 'string', `实际 ${create.status}`);

    const a = await makeVideo('api-a.mp4', { seconds: 2, audio: true });
    const b = await makeVideo('api-b.mp4', { seconds: 1.5, audio: false });
    const upA = await upload(projectId, a, 'API 模型 A');
    const upB = await upload(projectId, b, 'API 模型 B');
    check('上传两个视频', upA.status === 201 && upB.status === 201, `${upA.status}/${upB.status}`);

    const edit = await req('GET', `/api/projects/${projectId}/edit`);
    check('GET /edit 返回配置', edit.status === 200 && Array.isArray(edit.body?.config?.clips));
    check('自动生成两个片段', edit.body?.config?.clips?.length === 2, JSON.stringify(edit.body?.config?.clips?.map((c) => c.filename)));
    check('服务端返回视频时长', Object.keys(edit.body?.durations ?? {}).length === 2, JSON.stringify(edit.body?.durations));
    check('新项目 hasSavedConfig=false', edit.body?.hasSavedConfig === false);

    const config = edit.body.config;
    config.clips[0].model = 'API 模型 A';
    config.clips[0].transition = 'none';
    config.clips[0].text = { ...config.clips[0].text, showModel: true, showVersion: true, showCost: false, showDuration: true, showRating: true, note: 'API 备注' };
    config.clips[1].model = 'API 模型 B';
    config.clips[1].transition = 'fade';
    config.clips[1].transitionDuration = 0.4;
    config.intro.enabled = true;
    config.intro.duration = 1;
    config.intro.topic = 'API 对比测试';
    config.progress.show = true;
    config.output.mute = false;
    const bad = await req('PATCH', `/api/projects/${projectId}/edit`, {
      json: { config: { ...config, output: { ...config.output, width: 3840 } } },
    });
    check('PATCH 拒绝 4K 且明确报错', bad.status === 400 && String(bad.body?.error).includes('4K'), `${bad.status} ${JSON.stringify(bad.body)}`);

    const patch = await req('PATCH', `/api/projects/${projectId}/edit`, { json: { config } });
    check('PATCH 保存剪辑配置', patch.status === 200 && patch.body?.config?.intro?.topic === 'API 对比测试', `${patch.status} ${JSON.stringify(patch.body)}`);
    const again = await req('GET', `/api/projects/${projectId}/edit`);
    check('配置已持久化', again.body?.hasSavedConfig === true && again.body?.config?.clips?.[1]?.transition === 'fade');
    check('单片段文字开关持久化', again.body?.config?.clips?.[0]?.text?.showCost === false);

    const exp = await req('POST', `/api/projects/${projectId}/edit/export`, { json: { config } });
    const jobId = exp.body?.job?.id;
    check('创建导出任务（202）', exp.status === 202 && typeof jobId === 'string', `${exp.status} ${JSON.stringify(exp.body)}`);
    const job = await poll(projectId, jobId);
    check('任务完成', job?.status === 'done', JSON.stringify(job));
    check('任务报告 1920×1080', job?.width === 1920 && job?.height === 1080);
    check('任务有文件大小与时长', (job?.size ?? 0) > 100 * 1024 && (job?.duration ?? 0) > 2, JSON.stringify(job));

    // 取消任务：用较长素材确保 ffmpeg 还在处理时就取消；随后确认任务目录被清理。
    const long = await makeVideo('api-long.mp4', { seconds: 20, audio: true });
    const upLong = await upload(projectId, long, '取消测试');
    check('上传取消测试素材', upLong.status === 201, `${upLong.status} ${JSON.stringify(upLong.body)}`);
    const longEdit = await req('GET', `/api/projects/${projectId}/edit`);
    const longClip = longEdit.body.config.clips.find((c) => c.filename === upLong.body.item?.file?.filename);
    check('长片段已进入配置', Boolean(longClip), JSON.stringify(longEdit.body.config.clips.map((c) => c.filename)));
    const longConfig = {
      ...longEdit.body.config,
      clips: [{ ...longClip, transition: 'none' }],
      intro: { ...longEdit.body.config.intro, enabled: false },
    };
    const longExp = await req('POST', `/api/projects/${projectId}/edit/export`, { json: { config: longConfig } });
    check('创建取消测试任务', longExp.status === 202, `${longExp.status} ${JSON.stringify(longExp.body)}`);
    const longJobId = longExp.body?.job?.id;
    await new Promise((resolve) => setTimeout(resolve, 350));
    const cancel = await req('DELETE', `/api/projects/${projectId}/edit/export/${longJobId}`);
    check('取消导出返回 cancelled', cancel.status === 200 && cancel.body?.job?.status === 'cancelled', `${cancel.status} ${JSON.stringify(cancel.body)}`);
    const cancelled = await poll(projectId, longJobId, 20_000);
    check('取消后的任务状态保持 cancelled', cancelled?.status === 'cancelled', JSON.stringify(cancelled));
    if (process.env.OMNI_DATA_DIR) {
      const dir = path.join(process.env.OMNI_DATA_DIR, 'exports', String(longJobId));
      let exists = true;
      for (let i = 0; i < 20 && exists; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        exists = await import('node:fs/promises').then((fs) => fs.stat(dir).then(() => true).catch(() => false));
      }
      check('取消任务的工作目录已清理', !exists, dir);
    }
    const delLong = await req('DELETE', `/api/projects/${projectId}/items/${upLong.body.item.id}`);
    check('清理取消测试素材', delLong.status === 200, `实际 ${delLong.status}`);

    const dl = await req('GET', `/api/projects/${projectId}/edit/export/${jobId}/download`, { raw: true });
    const buf = Buffer.from(await dl.arrayBuffer());
    const out = path.join(tmp, 'api-out.mp4');
    writeFileSync(out, buf);
    check('下载返回 200 且是 MP4', dl.status === 200 && buf.subarray(4, 8).toString('latin1') === 'ftyp', `HTTP ${dl.status}, ${buf.length} bytes`);
    check('下载文件名带 .mp4', /attachment;.*\.mp4/i.test(dl.headers.get('content-disposition') ?? ''), dl.headers.get('content-disposition') ?? '');
    try {
      const probe = JSON.parse(
        run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', out]),
      );
      const video = probe.streams.find((s) => s.codec_type === 'video');
      const audio = probe.streams.find((s) => s.codec_type === 'audio');
      check('ffprobe：H.264 1920×1080', video?.codec_name === 'h264' && video?.width === 1920 && video?.height === 1080, JSON.stringify(video));
      check('ffprobe：30fps', video?.avg_frame_rate === '30/1', video?.avg_frame_rate);
      check('ffprobe：保留音轨', audio?.codec_name === 'aac', JSON.stringify(audio));
      check('ffprobe：时长约 4.1s（片头 1 + 2 + 1.5 - 0.4）', Math.abs(Number(probe.format.duration) - 4.1) < 0.2, probe.format.duration);
    } catch (err) {
      check('ffprobe 可用并校验输出', false, String(err.message).slice(0, 500));
    }

    const del = await req('DELETE', `/api/projects/${projectId}/items/${upA.body.item.id}`);
    check('删除一个原视频', del.status === 200, `实际 ${del.status}`);
    const missing = await req('GET', `/api/projects/${projectId}/edit`);
    check('删除原视频后剪辑引用已被清理', Array.isArray(missing.body?.missing) && missing.body.missing.length === 0, JSON.stringify(missing.body?.missing));
    check('失效引用不再进入配置', !missing.body?.config?.clips?.some((c) => c.filename === upA.body.item.file.filename));
    const badExport = await req('POST', `/api/projects/${projectId}/edit/export`, {
      json: { config: { ...config, clips: [{ ...config.clips[0], filename: upA.body.item.file.filename }] } },
    });
    check('只剩已删除视频时拒绝导出', badExport.status === 400, `${badExport.status} ${JSON.stringify(badExport.body)}`);
  } finally {
    if (projectId) await req('DELETE', `/api/projects/${projectId}`).catch(() => {});
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n通过 ${passed} 项，失败 ${failures.length} 项`);
  if (failures.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
