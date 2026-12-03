#!/usr/bin/env node
/**
 * 容器内剪辑导出冒烟（由 docker-runtime-test.mjs 通过 docker exec 调用）。
 * 前置：容器里已有 node、ffmpeg、ffprobe；使用容器内部 API 访问。
 * 用法：node /tmp/rt-edit-smoke.mjs <cookie> <projectId>
 * 输出：最后一行 JSON { checks: [{name, ok, detail}], ... }
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.RT_BASE ?? 'http://127.0.0.1:3000';
const [cookie, projectId] = process.argv.slice(2);
const tmp = mkdtempSync(path.join(os.tmpdir(), 'rt-edit-'));
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
}
function run(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 120_000 });
  if (r.status !== 0) throw new Error(`${bin} failed: ${(r.stderr ?? '').slice(-2000)}`);
  return r.stdout;
}
async function req(method, pathname, { json, form, raw } = {}) {
  const init = { method, headers: { cookie } };
  if (json !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (form) init.body = form;
  const res = await fetch(`${BASE}${pathname}`, init);
  if (raw) return { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}
async function makeVideo(name, { audio }) {
  const out = path.join(tmp, name);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30'];
  if (audio) args.push('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000');
  args.push('-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
  if (audio) args.push('-c:a', 'aac', '-shortest');
  args.push(out);
  run('ffmpeg', args);
  return out;
}
async function upload(filePath, title) {
  const fd = new FormData();
  fd.append('file', new File([readFileSync(filePath)], path.basename(filePath), { type: 'video/mp4' }));
  fd.append('title', title);
  return req('POST', `/api/projects/${projectId}/items/upload`, { form: fd });
}
async function main() {
  const a = await makeVideo('a.mp4', { audio: true });
  const b = await makeVideo('b.mp4', { audio: false });
  const upA = await upload(a, '容器模型 A');
  const upB = await upload(b, '容器模型 B');
  check('容器内上传两个视频', upA.status === 201 && upB.status === 201, `${upA.status}/${upB.status}`);
  const edit = await req('GET', `/api/projects/${projectId}/edit`);
  check('容器内读取剪辑配置', edit.status === 200 && edit.body?.config?.clips?.length === 2, JSON.stringify(edit.body?.config?.clips?.map((c) => c.filename)));
  const config = edit.body.config;
  config.clips[0].model = '容器模型 A';
  config.clips[0].transition = 'none';
  config.clips[1].model = '容器模型 B';
  config.clips[1].transition = 'fade';
  config.clips[1].transitionDuration = 0.4;
  config.intro.enabled = true;
  config.intro.duration = 1;
  config.intro.topic = '容器内四宫格片头';
  config.progress.show = true;
  const patch = await req('PATCH', `/api/projects/${projectId}/edit`, { json: { config } });
  check('容器内保存剪辑配置', patch.status === 200, `${patch.status} ${JSON.stringify(patch.body)}`);
  const exp = await req('POST', `/api/projects/${projectId}/edit/export`, { json: { config } });
  const jobId = exp.body?.job?.id;
  check('容器内创建导出任务', exp.status === 202 && !!jobId, `${exp.status} ${JSON.stringify(exp.body)}`);
  let job = null;
  for (let i = 0; i < 120; i += 1) {
    const r = await req('GET', `/api/projects/${projectId}/edit/export/${jobId}`);
    job = r.body?.job ?? null;
    if (job?.status === 'done' || job?.status === 'failed' || job?.status === 'cancelled') break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  check('容器内导出完成', job?.status === 'done', JSON.stringify(job));
  const dl = await req('GET', `/api/projects/${projectId}/edit/export/${jobId}/download`, { raw: true });
  const out = path.join(tmp, 'out.mp4');
  writeFileSync(out, dl.body);
  check('容器内下载 MP4', dl.status === 200 && dl.body.subarray(4, 8).toString('latin1') === 'ftyp', `HTTP ${dl.status}, ${dl.body.length} bytes`);
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', out]));
  const video = probe.streams.find((s) => s.codec_type === 'video');
  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  check('容器内 ffprobe：H.264 1920×1080', video?.codec_name === 'h264' && video?.width === 1920 && video?.height === 1080, JSON.stringify(video));
  check('容器内 ffprobe：30fps', video?.avg_frame_rate === '30/1', video?.avg_frame_rate);
  check('容器内 ffprobe：AAC 音轨', audio?.codec_name === 'aac', JSON.stringify(audio));
  check('容器内 ffprobe：时长约 4.6s', Math.abs(Number(probe.format.duration) - 4.6) < 0.25, probe.format.duration);
  process.stdout.write(JSON.stringify({ checks, size: dl.body.length, duration: Number(probe.format.duration) }));
}
main().catch((err) => {
  process.stdout.write(JSON.stringify({ error: err.message, checks }));
  process.exitCode = 1;
});
