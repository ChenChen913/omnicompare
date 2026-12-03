#!/usr/bin/env node
/**
 * 剪辑配置 / 时间轴纯逻辑单元测试（不启动服务、不需要 FFmpeg）。
 * 运行：bun scripts/video-edit-unit-test.mjs
 */
import {
  normalizeEditConfig,
  normalizeClip,
  resolveClipStyle,
  validateOutputRequest,
} from '../src/lib/video-edit/normalize.ts';
import { buildTimeline, fitTransition, segmentAt, segmentProgress } from '../src/lib/video-edit/timeline.ts';
import { defaultClipText, defaultEditConfig, defaultEditTextStyle } from '../src/lib/video-edit/types.ts';
import { syncConfigWithProject } from '../src/lib/video-edit/project.ts';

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
function eq(name, actual, expected) {
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`);
}
function near(name, actual, expected, tolerance = 0.001) {
  check(name, Math.abs(actual - expected) <= tolerance, `实际 ${actual}，期望 ${expected}`);
}

const clip = (filename, overrides = {}) => ({
  filename,
  model: `Model ${filename}`,
  modelVersion: '',
  costUSD: null,
  durationMs: null,
  rating: null,
  notes: '',
  prompt: '',
  start: 0,
  end: 0,
  enabled: true,
  transition: 'fade',
  transitionDuration: 0.5,
  text: defaultClipText(),
  ...overrides,
});

console.log('\n=== normalize ===');
{
  const config = normalizeEditConfig({
    clips: [
      clip('a.mp4'),
      clip('a.mp4'),
      clip('../evil.mp4'),
      clip('b.mov', { start: -3, end: 99999, transition: 'hack', transitionDuration: 99 }),
    ],
    intro: { duration: 0.1, borderWidth: 99, borderColor: 'red' },
    textStyle: { fontSize: 1000, position: 'nowhere', color: 'white' },
    defaultTransition: 'zoom',
    defaultTransitionDuration: 9,
    output: { width: 3840, height: 1080, fps: 30, mute: true },
  });
  eq('去重/丢弃非法文件名', config.clips.map((c) => c.filename), ['a.mp4', 'b.mov']);
  eq('片段时长边界', [config.clips[1].start, config.clips[1].end], [0, 24 * 60 * 60]);
  eq('非法转场回落', config.clips[1].transition, 'fade');
  eq('片头参数收敛', [config.intro.duration, config.intro.borderWidth, config.intro.borderColor], [0.5, 20, '#ef4444']);
  eq('文字样式收敛', [config.textStyle.fontSize, config.textStyle.position, config.textStyle.color], [160, 'bottom-left', '#ffffff']);
  eq('全局转场保留', [config.defaultTransition, config.defaultTransitionDuration], ['zoom', 2]);
  eq('输出不静默改分辨率（normalize 层）', [config.output.width, config.output.height], [1920, 1080]);
}
check('非法文件名片段直接拒绝', normalizeClip({ filename: 'x/../a.mp4' }) === null);
check('允许列表过滤已删除视频', normalizeEditConfig({ clips: [clip('a.mp4'), clip('b.mp4')] }, new Set(['a.mp4'])).clips.length === 1);
eq('显式拒绝 4K', validateOutputRequest({ width: 3840 }), '当前版本只支持 1920 宽度（4K 导出尚未实现）');
eq('显式拒绝 60fps', validateOutputRequest({ fps: 60 }), '当前版本只支持 30 FPS（60 FPS 导出尚未实现）');
eq('显式拒绝 H.265', validateOutputRequest({ videoCodec: 'h265' }), '当前版本只支持 H.264 编码（H.265 尚未实现）');
check('默认输出通过校验', validateOutputRequest(defaultEditConfig().output) === null);

{
  const global = { ...defaultEditTextStyle(), color: '#ffffff', fontSize: 40 };
  const c = clip('a.mp4', { text: { ...defaultClipText(), style: { color: '#ff0000' } } });
  const style = resolveClipStyle(global, c);
  eq('单片段覆盖颜色 + 继承字号', [style.color, style.fontSize], ['#ff0000', 40]);
}
{
  const normalized = normalizeEditConfig({
    clips: [clip('a.mp4', { text: { ...defaultClipText(), style: { color: '#ff0000' } } })],
  });
  const partial = normalized.clips[0].text.style;
  eq('单片段样式只保存明确覆盖的字段', Object.keys(partial ?? {}), ['color']);
  const changedGlobal = { ...normalized.textStyle, fontSize: 56, position: 'top-left' };
  const style = resolveClipStyle(changedGlobal, normalized.clips[0]);
  eq('全局字号/位置变化同步到未覆盖字段', [style.color, style.fontSize, style.position], ['#ff0000', 56, 'top-left']);
}

console.log('\n=== timeline ===');
{
  const config = defaultEditConfig();
  config.intro.enabled = false;
  config.clips = [clip('a.mp4', { transition: 'none' }), clip('b.mp4', { transition: 'none' })];
  const timeline = buildTimeline({ config, durations: new Map([['a.mp4', 3], ['b.mp4', 2]]) });
  near('无片头、无转场总时长', timeline.totalDuration, 5);
  eq('首段 start=0', timeline.segments[0].start, 0);
  eq('第二段 start=3', timeline.segments[1].start, 3);
}
{
  const config = defaultEditConfig();
  config.intro.enabled = true;
  config.intro.duration = 2;
  config.clips = [clip('a.mp4', { transition: 'none' }), clip('b.mp4', { transition: 'fade', transitionDuration: 0.5 })];
  const timeline = buildTimeline({ config, durations: new Map([['a.mp4', 3], ['b.mp4', 2]]) });
  near('片头 + 淡入淡出总时长', timeline.totalDuration, 2 + 3 + 2 - 0.5);
  near('第二段与转场重叠起点', timeline.segments[2].start, 4.5);
  eq('重叠区归入后一段', segmentAt(timeline, 4.7)?.filename, 'b.mp4');
  near('段内进度按最终时间轴', segmentProgress(timeline.segments[2], 5.5), 0.5);
}
{
  const config = defaultEditConfig();
  config.intro.enabled = false;
  config.clips = [clip('a.mp4'), clip('b.mp4')];
  const timeline = buildTimeline({ config, durations: new Map([['a.mp4', 0.4], ['b.mp4', 0.4]]) });
  near('转场被较短片段约束', timeline.segments[1].transitionDuration, 0.2);
  near('总时长不会为负', timeline.totalDuration, 0.6);
}
eq('转场不超过前后片段一半', fitTransition(2, 3, 1), 0.5);
eq('0 秒转场保持直接切换', fitTransition(0, 3, 2), 0);
{
  const config = defaultEditConfig();
  config.intro.enabled = false;
  config.clips = [clip('a.mp4', { enabled: false }), clip('b.mp4')];
  const timeline = buildTimeline({ config, durations: new Map([['a.mp4', 3], ['b.mp4', 2]]) });
  eq('禁用片段不进时间轴', timeline.segments.map((s) => s.filename), ['b.mp4']);
}

console.log('\n=== project sync ===');
{
  const now = '2026-12-01T00:00:00.000Z';
  const item = (filename, order) => ({
    id: filename,
    kind: 'video',
    title: `title-${filename}`,
    order,
    aspectRatio: null,
    createdAt: now,
    updatedAt: now,
    file: { filename, originalName: filename, size: 1, mimeType: 'video/mp4' },
    eval: { model: `model-${filename}` },
  });
  const project = { id: 'p', name: 'P', items: [item('a.mp4', 0), item('b.mp4', 1), item('c.mp4', 2)] };
  const config = defaultEditConfig();
  config.clips = [clip('b.mp4'), clip('a.mp4')];
  const synced = syncConfigWithProject(project, config);
  eq('保留用户顺序并追加新视频', synced.clips.map((c) => c.filename), ['b.mp4', 'a.mp4', 'c.mp4']);
  eq('新片段继承项目模型名', synced.clips[2].model, 'model-c.mp4');
  eq('主题回落到首个 Prompt 或项目名', synced.intro.topic, 'P');
}

console.log(`\n通过 ${passed} 项，失败 ${failures.length} 项`);
if (failures.length) process.exitCode = 1;
