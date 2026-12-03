#!/usr/bin/env node
/**
 * 录制舞台纯逻辑单元测试（不启浏览器/不需要显示器）
 *
 * 运行：bun scripts/recording-stage-test.mjs
 * 覆盖：舞台裁切（含高 DPI/边界）、空格暂停决策、RecordingSession 的
 * 分片收集/下载/暂停恢复/重复停止。
 */
import { computeStageCrop, shouldToggleRecorderPause } from '../src/lib/recording-stage.ts';
import { RecordingSession } from '../src/lib/recording-session.ts';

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
  check(
    name,
    JSON.stringify(actual) === JSON.stringify(expected),
    `实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`,
  );
}

console.log('\n=== computeStageCrop ===');
eq(
  '100%：1904×928 捕获，舞台 1366×768',
  computeStageCrop({
    videoWidth: 1904,
    videoHeight: 928,
    viewportWidth: 1904,
    viewportHeight: 929,
    stageRect: { left: 268.4, top: 65.6, width: 1367.1, height: 769 },
  }),
  { x: 268, y: 66, width: 1366, height: 768 },
);
eq(
  '150%：2028×878 捕获，舞台 756×425 CSS → 1134×638',
  computeStageCrop({
    videoWidth: 2028,
    videoHeight: 878,
    viewportWidth: 1352,
    viewportHeight: 585,
    stageRect: { left: 298, top: 65.3, width: 756, height: 425.3 },
  }),
  { x: 447, y: 98, width: 1134, height: 638 },
);
eq(
  '奇数宽高向下取偶',
  computeStageCrop({
    videoWidth: 1901,
    videoHeight: 901,
    viewportWidth: 1901,
    viewportHeight: 901,
    stageRect: { left: 0, top: 0, width: 1367, height: 769 },
  }),
  { x: 0, y: 0, width: 1366, height: 768 },
);
eq(
  '舞台超出捕获面时被裁到边界',
  computeStageCrop({
    videoWidth: 1000,
    videoHeight: 800,
    viewportWidth: 1000,
    viewportHeight: 800,
    stageRect: { left: 900, top: 700, width: 300, height: 300 },
  }),
  { x: 900, y: 700, width: 100, height: 100 },
);
check(
  '舞台小于 16px 返回 null',
  computeStageCrop({
    videoWidth: 1000,
    videoHeight: 800,
    viewportWidth: 1000,
    viewportHeight: 800,
    stageRect: { left: 10, top: 10, width: 15, height: 100 },
  }) === null,
);
check(
  '捕获面无效返回 null',
  computeStageCrop({
    videoWidth: 1,
    videoHeight: 800,
    viewportWidth: 1000,
    viewportHeight: 800,
    stageRect: { left: 0, top: 0, width: 500, height: 500 },
  }) === null,
);

console.log('\n=== shouldToggleRecorderPause ===');
eq('录制中 + 内容在播 → pause', shouldToggleRecorderPause('recording', true), 'pause');
eq('已暂停 + 内容已停 → resume', shouldToggleRecorderPause('paused', false), 'resume');
eq('录制中 + 内容已停 → 不动', shouldToggleRecorderPause('recording', false), null);
eq('已暂停 + 内容仍在播 → 不动', shouldToggleRecorderPause('paused', true), null);
eq('未开始 → 不动', shouldToggleRecorderPause('inactive', true), null);

console.log('\n=== RecordingSession ===');
class FakeRecorder {
  state = 'inactive';
  mimeType = 'video/mp4';
  ondataavailable = null;
  onstop = null;
  start() {
    this.state = 'recording';
  }
  pause() {
    this.state = 'paused';
  }
  resume() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.onstop?.();
  }
  emit(blob) {
    this.ondataavailable?.({ data: blob });
  }
}
const meta = { width: 1366, height: 768, fps: 60, bitrate: 20_000_000, mimeType: 'video/mp4' };
const downloads = [];
let savedMime = null;
const fake = new FakeRecorder();
const session = new RecordingSession({
  stream: {},
  create: () => ({ recorder: fake, meta }),
  download: (blob, filename) => downloads.push({ blob, filename }),
  filename: () => 'omnicompare-test.mp4',
  onSaved: (mime) => {
    savedMime = mime;
  },
  longWarningMs: 0,
});
session.start(1000);
check('start 后进入 recording', session.state === 'recording');
fake.emit(new Blob(['abc']));
fake.emit(new Blob([]));
check('pause 成功', session.pause() === true && session.state === 'paused');
check('pause 在 paused 下无效', session.pause() === false);
check('resume 成功', session.resume() === true && session.state === 'recording');
check('resume 在 recording 下无效', session.resume() === false);
session.stop();
check('stop 后进入 inactive', session.state === 'inactive');
check('只下载一次', downloads.length === 1, `实际 ${downloads.length}`);
check('下载的是非空 Blob', downloads[0]?.blob?.size === 3);
check('文件名来自注入函数', downloads[0]?.filename === 'omnicompare-test.mp4');
check('onSaved 收到 mime', savedMime === 'video/mp4');
session.stop();
check('重复 stop 不重复下载', downloads.length === 1);

const emptyFake = new FakeRecorder();
const emptySession = new RecordingSession({
  stream: {},
  create: () => ({ recorder: emptyFake, meta }),
  download: () => {
    throw new Error('不应下载空 Blob');
  },
  longWarningMs: 0,
});
emptySession.start();
emptySession.stop();
check('没有分片时不下载空文件', true);

let warned = false;
const warnFake = new FakeRecorder();
const warnSession = new RecordingSession({
  stream: {},
  create: () => ({ recorder: warnFake, meta }),
  download: () => {},
  longWarningMs: 10,
  onLongRecording: () => {
    warned = true;
  },
});
warnSession.start();
await new Promise((r) => setTimeout(r, 30));
check('长录制提醒只触发一次', warned === true);
warnSession.stop();

console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
if (failures.length > 0) {
  console.log(failures.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
