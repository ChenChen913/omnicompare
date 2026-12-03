#!/usr/bin/env node
/**
 * 录屏纯函数单元测试（不需要浏览器/显示器）
 *
 * 运行：bun scripts/screen-recorder-test.mjs
 * Node 不能直接 import .ts，所以用 bun；CI regression job 也用它。
 *
 * 重点覆盖高 DPI 缺陷：Windows 125%/150% 缩放下，捕获请求必须按
 * CSS 像素 × DPR 要物理像素，否则成片分辨率只有 CSS 像素大小。
 */
import {
  captureTargetSize,
  recordingBitrate,
  recordingFilename,
} from '../src/lib/screen-recorder.ts';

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

console.log('\n=== captureTargetSize（CSS × DPR）===');
eq('100% 缩放不变', captureTargetSize(1904, 929, 1), { width: 1904, height: 929 });
eq('125% 缩放要物理像素', captureTargetSize(1536, 864, 1.25), { width: 1920, height: 1080 });
eq('150% 缩放要物理像素', captureTargetSize(1352, 585, 1.5), { width: 2028, height: 878 });
eq('200% 缩放（4K 屏常见）', captureTargetSize(1920, 1080, 2), { width: 3840, height: 2160 });
eq('DPR 缺失按 1', captureTargetSize(1440, 900, undefined), { width: 1440, height: 900 });
eq('DPR 非法按 1', captureTargetSize(1440, 900, Number.NaN), { width: 1440, height: 900 });
eq('极小窗口也不为 0', captureTargetSize(0.2, 0.2, 1), { width: 1, height: 1 });

console.log('\n=== recordingBitrate（下限 20M / H.264 上限 50M / VP9 上限 80M）===');
const mp4 = 'video/mp4;codecs=avc1.640033,mp4a.40.2';
const webm = 'video/webm;codecs=vp9,opus';
check('1366×768@60 H.264 落到下限 20M', recordingBitrate(1366, 768, 60, mp4) === 20_000_000);
check(
  '1920×1080@60 H.264 按 0.2bpp 计算',
  recordingBitrate(1920, 1080, 60, mp4) === Math.round(1920 * 1080 * 60 * 0.2),
);
check('3840×2160@60 H.264 封顶 50M', recordingBitrate(3840, 2160, 60, mp4) === 50_000_000);
check('3840×2160@60 VP9 封顶 80M', recordingBitrate(3840, 2160, 60, webm) === 80_000_000);
check('VP9 1080p60 按 0.25bpp', recordingBitrate(1920, 1080, 60, webm) === Math.round(1920 * 1080 * 60 * 0.25));

console.log('\n=== recordingFilename（扩展名跟随实际编码）===');
const at = new Date(2026, 11, 3, 9, 5, 7);
check('MP4 用 .mp4', recordingFilename(mp4, at) === 'omnicompare-20261203-090507.mp4');
check('WebM 用 .webm', recordingFilename(webm, at) === 'omnicompare-20261203-090507.webm');

console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
if (failures.length > 0) {
  console.log(failures.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
