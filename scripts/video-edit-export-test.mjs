#!/usr/bin/env node
/**
 * 服务端 FFmpeg 合成端到端测试（真实生成媒体，不依赖浏览器/服务）。
 *
 * 运行（Windows 示例）：
 *   set OMNI_FFMPEG_PATH=C:\...\ffmpeg.exe
 *   set OMNI_FFPROBE_PATH=C:\...\ffprobe.exe
 *   bun scripts/video-edit-export-test.mjs
 *
 * 覆盖：4 段不同分辨率/宽高比/帧率/有无音轨、入出点、四宫格片头、
 * 文字图层、fade/slide/zoom/none 转场、静音输出、取消、原文件不变、输出可被 ffprobe 读取。
 */
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-edit-test-'));
const KEEP_ARTIFACTS = process.env.OMNI_EDIT_TEST_KEEP === '1';
process.env.OMNI_DATA_DIR = path.join(ROOT, 'data');
process.env.OMNI_FFMPEG_PATH = process.env.OMNI_FFMPEG_PATH || 'ffmpeg';
process.env.OMNI_FFPROBE_PATH = process.env.OMNI_FFPROBE_PATH || 'ffprobe';
const FFMPEG = process.env.OMNI_FFMPEG_PATH;
const FFPROBE = process.env.OMNI_FFPROBE_PATH;

const { preparePlan, renderPlan, buildFinalFilter, EditError } = await import('../src/lib/video-edit/ffmpeg.ts');
const { defaultClipText, defaultEditConfig, defaultEditTextStyle } = await import('../src/lib/video-edit/types.ts');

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
function near(name, actual, expected, tolerance = 0.08) {
  check(name, Math.abs(actual - expected) <= tolerance, `实际 ${actual}，期望 ${expected} ±${tolerance}`);
}

function run(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { ...opts, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => (stdout += d));
    child.stderr?.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr.slice(-3000) || `${bin} exit ${code}`))));
  });
}

async function probe(file) {
  const { stdout } = await run(FFPROBE, [
    '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file,
  ]);
  const parsed = JSON.parse(stdout);
  const video = parsed.streams.find((s) => s.codec_type === 'video');
  const audio = parsed.streams.find((s) => s.codec_type === 'audio');
  return {
    duration: Number(parsed.format.duration),
    size: Number(parsed.format.size),
    width: video?.width,
    height: video?.height,
    fps: video?.avg_frame_rate,
    codec: video?.codec_name,
    audio: audio ? { codec: audio.codec_name, duration: Number(audio.duration) } : null,
  };
}

async function sha(file) {
  return createHash('sha256').update(await fsp.readFile(file)).digest('hex');
}

async function makeMedia(projectFiles, name, { size, fps, seconds, audio = true }) {
  const out = path.join(projectFiles, name);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${fps}`];
  if (audio) args.push('-f', 'lavfi', '-i', `sine=frequency=${320 + Math.floor(Math.random() * 300)}:sample_rate=48000`);
  args.push('-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
  if (audio) args.push('-c:a', 'aac', '-shortest');
  args.push(out);
  await run(FFMPEG, args);
  return out;
}

const clip = (filename, overrides = {}) => ({
  filename,
  model: `Model ${filename}`,
  modelVersion: 'v1',
  costUSD: 0.12,
  durationMs: 1234,
  rating: 4.5,
  notes: `备注 ${filename}`,
  prompt: '测试提示词',
  start: 0,
  end: 0,
  enabled: true,
  transition: 'fade',
  transitionDuration: 0.4,
  text: { ...defaultClipText(), showNotes: true, note: `note ${filename}` },
  ...overrides,
});

console.log(`临时目录：${ROOT}`);
const projectId = 'edit-e2e';
const projectDir = path.join(process.env.OMNI_DATA_DIR, 'projects', projectId);
const filesDir = path.join(projectDir, 'files');
const workDir = path.join(ROOT, 'work');
await fsp.mkdir(filesDir, { recursive: true });
await fsp.mkdir(workDir, { recursive: true });

const specs = [
  ['a.mp4', { size: '1920x1080', fps: 30, seconds: 2.2, audio: true }],
  ['b.mp4', { size: '1280x720', fps: 25, seconds: 1.8, audio: true }],
  ['c.mp4', { size: '720x1280', fps: 30, seconds: 1.6, audio: true }],
  ['d.mp4', { size: '1280x720', fps: 24, seconds: 1.4, audio: false }],
];
for (const [name, spec] of specs) await makeMedia(filesDir, name, spec);

const now = new Date().toISOString();
const items = specs.map(([name], index) => ({
  id: `item-${index}`,
  kind: 'video',
  title: `Model ${name}`,
  order: index,
  aspectRatio: null,
  createdAt: now,
  updatedAt: now,
  file: { filename: name, originalName: name, size: 1, mimeType: 'video/mp4' },
  eval: { model: `Model ${name}`, modelVersion: 'v1', costUSD: 0.12, durationMs: 1234, rating: 4.5 },
}));
const project = { id: projectId, name: 'E2E 项目', items, settings: {} };

const config = defaultEditConfig();
config.intro.enabled = true;
config.intro.duration = 1;
config.intro.topic = '四宫格片头测试';
config.textStyle = { ...defaultEditTextStyle(), fontSize: 36, color: '#ffffff' };
config.clips = [
  clip('a.mp4', { transition: 'none' }),
  clip('b.mp4', { start: 0.3, end: 1.5, transition: 'fade', transitionDuration: 0.4 }),
  clip('c.mp4', { transition: 'slide', transitionDuration: 0.3, text: { ...defaultClipText(), style: { fontFamily: 'serif', fontWeight: 'normal' } } }),
  clip('d.mp4', { transition: 'zoom', transitionDuration: 0.3, text: { ...defaultClipText(), style: { fontFamily: 'mono', fontWeight: 'normal' } } }),
];

console.log('\n=== filter 结构 ===');
{
  const segments = [
    { kind: 'intro', sourceStart: 0, duration: 1, hasAudio: true, timelineStart: 0, transition: 'none', transitionDuration: 0 },
    { kind: 'clip', clipIndex: 0, filename: 'a.mp4', sourceStart: 0, duration: 2.2, hasAudio: true, timelineStart: 1, transition: 'none', transitionDuration: 0 },
    { kind: 'clip', clipIndex: 1, filename: 'b.mp4', sourceStart: 0.3, duration: 1.2, hasAudio: true, timelineStart: 2.8, transition: 'fade', transitionDuration: 0.4 },
  ];
  const built = buildFinalFilter(segments, config, ['clip-0.txt', 'clip-1.txt']);
  check('含 xfade 淡入淡出', built.filter.includes('xfade=transition=fade'));
  check('含文字 drawtext', built.filter.includes('drawtext='));
  check('含进度 drawbox', built.filter.includes('drawbox='));
  check('已结束片段进度收成小点（enable 时间轴）', built.filter.includes("enable='gte(t,"));
  near('filter 总时长', built.totalDuration, 1 + 2.2 + 1.2 - 0.4);
}

const before = Object.fromEntries(await Promise.all(specs.map(async ([name]) => [name, await sha(path.join(filesDir, name))])));
const output = path.join(workDir, 'out.mp4');
const plan = await preparePlan(project, config, workDir, output);
near('时间轴总时长（入点 0.3/出点 1.5）', plan.totalDuration, 1 + 2.2 + 1.2 + 1.6 + 1.4 - 0.4 - 0.3 - 0.3, 0.05);
{
  const fullFilter = buildFinalFilter(plan.segments, config, [], {
    sans: 'font-sans.ttf',
    serif: 'font-serif.ttf',
    mono: 'font-mono.ttf',
  }, {
    sans: 'font-sans-bold.ttf',
    serif: 'font-serif-bold.ttf',
    mono: 'font-mono-bold.ttf',
  });
  check('serif 字体分支', fullFilter.filter.includes('fontfile=font-serif.ttf'));
  check('mono 字体分支', fullFilter.filter.includes('fontfile=font-mono.ttf'));
  check('默认粗体使用 bold 字体', fullFilter.filter.includes('fontfile=font-sans-bold.ttf'));
}
const result = await renderPlan(plan, { onProgress: () => {} });
check('输出文件存在且 > 100KB', result.size > 100 * 1024, `size=${result.size}`);
const info = await probe(output);
check('H.264', info.codec === 'h264');
check('1920×1080', info.width === 1920 && info.height === 1080, `${info.width}x${info.height}`);
check('30fps', info.fps === '30/1', info.fps);
near('成片时长正确', info.duration, plan.totalDuration, 0.15);
check('保留音轨', info.audio?.codec === 'aac', JSON.stringify(info.audio));
near('音轨与视频时长接近', Math.abs((info.audio?.duration ?? 0) - info.duration), 0, 0.25);

console.log('\n=== 原文件与失败路径 ===');
for (const [name] of specs) {
  check(`原视频未被修改：${name}`, (await sha(path.join(filesDir, name))) === before[name]);
}

// 取消：立即 abort，ffmpeg 尚未完成
{
  const cancelOut = path.join(workDir, 'cancel.mp4');
  const controller = new AbortController();
  const p = renderPlan({ ...plan, outputPath: cancelOut }, { signal: controller.signal, onProgress: () => {} }).catch((err) => err);
  setTimeout(() => controller.abort(), 5);
  const err = await p;
  check('取消返回 cancelled 错误', err instanceof EditError && err.code === 'cancelled', String(err));
  const exists = await fsp.stat(cancelOut).then((s) => s.size).catch(() => 0);
  check('取消后不产生可用成片', exists === 0, `size=${exists}`);
}

// 静音
{
  const muteConfig = { ...config, output: { ...config.output, mute: true } };
  const muteOut = path.join(workDir, 'mute.mp4');
  const mutePlan = await preparePlan(project, muteConfig, workDir, muteOut);
  await renderPlan(mutePlan, { onProgress: () => {} });
  const muteInfo = await probe(muteOut);
  check('静音输出无音轨', muteInfo.audio === null, JSON.stringify(muteInfo.audio));
}

// 两个视频、无片头、无转场、静音：验证最基础的直接拼接路径
{
  const twoConfig = {
    ...config,
    intro: { ...config.intro, enabled: false },
    clips: [
      { ...config.clips[0], transition: 'none', text: { ...defaultClipText(), style: { visible: false } } },
      { ...config.clips[1], transition: 'none', text: { ...defaultClipText(), style: { visible: false } } },
    ],
    output: { ...config.output, mute: true },
  };
  const twoOut = path.join(workDir, 'two.mp4');
  const twoPlan = await preparePlan(project, twoConfig, workDir, twoOut);
  near('两段基础拼接总时长', twoPlan.totalDuration, 2.2 + 1.2, 0.05);
  await renderPlan(twoPlan, { onProgress: () => {} });
  const twoInfo = await probe(twoOut);
  check('两段基础拼接输出可读', twoInfo.codec === 'h264' && twoInfo.width === 1920 && twoInfo.height === 1080);
  near('两段基础拼接时长正确', twoInfo.duration, 3.4, 0.15);
  check('两段基础拼接无音轨', twoInfo.audio === null);
}

// 缺失文件：preparePlan 应拒绝
{
  const badProject = { ...project, items: project.items.filter((it) => it.file.filename !== 'a.mp4') };
  const badConfig = { ...config, clips: [config.clips[0]] };
  const bad = await preparePlan(badProject, badConfig, workDir, path.join(workDir, 'bad.mp4')).then(
    () => null,
    (err) => err,
  );
  check('删除原视频后拒绝导出', bad instanceof EditError && ['missing_video', 'no_clips'].includes(bad.code), String(bad));
}

if (KEEP_ARTIFACTS) {
  console.log(`\n测试产物保留：${ROOT}`);
} else {
  await fsp.rm(ROOT, { recursive: true, force: true }).catch(() => {});
}
console.log(`\n通过 ${passed} 项，失败 ${failures.length} 项`);
if (failures.length) process.exitCode = 1;
