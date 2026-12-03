#!/usr/bin/env node
/**
 * 录制画质基线驱动（真实 Chrome + 真实 getDisplayMedia）
 *
 * 运行：
 *   node scripts/recording-bench/run.mjs --label 1080p --width 1920 --height 1080 --duration 12000
 *   node scripts/recording-bench/run.mjs --label 4k-synthetic --mode synthetic4k --duration 10000
 *
 * 每次运行都会：起本地服务 → 起 Chrome（CDP 置前 + 自动选标签页）→ 页面录制 →
 * 收成片 → ffprobe/ffmpeg 测分辨率、实际码率、有效帧率、模糊度、音画偏移 → 落盘 JSON。
 *
 * 边界：窗口高度受物理屏幕限制（本机 1080p），因此无法在本机产出真正的 4K 屏幕捕获；
 * synthetic4k 只测编码器性能。没有真实屏幕/用户手势时不要引用本脚本的数字。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT_ROOT = path.join(DIR, 'out');
const CHROME =
  process.env.CHROME_PATH ??
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(
    (p) => existsSync(p),
  );

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const LABEL = argOf('--label', 'display');
const WIDTH = Number(argOf('--width', '1920'));
const HEIGHT = Number(argOf('--height', '1080'));
const DPR = Number(argOf('--dpr', '1'));
const DURATION = Number(argOf('--duration', '12000'));
const MODE = argOf('--mode', 'display');
const POSITION = argOf('--position', '0,0');
const HIRES = args.includes('--hires');
const PORT = Number(argOf('--port', String(4500 + Math.floor(Math.random() * 300))));
const DEBUG_PORT = Number(argOf('--debug-port', String(9300 + Math.floor(Math.random() * 300))));

if (!CHROME) {
  console.error('找不到 Chrome/Edge，请用 CHROME_PATH 指定');
  process.exit(1);
}

const runDir = path.join(OUT_ROOT, LABEL);
rmSync(runDir, { recursive: true, force: true });
mkdirSync(runDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const child = spawn(process.execPath, [path.join(DIR, 'server.mjs')], {
    env: { ...process.env, BENCH_PORT: String(PORT), BENCH_OUT: runDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => process.stdout.write(`  [server] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`  [server:err] ${d}`));
  return child;
}

function launchChrome(profile) {
  const url = `http://127.0.0.1:${PORT}/bench.html?duration=${DURATION}${MODE === 'synthetic4k' ? '&mode=synthetic4k' : ''}${HIRES ? '&hires=1' : ''}`;
  const chromeArgs = [
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    // CDP 会触发"正在被自动化软件控制"信息条，它会被标签页捕获算进画面（+55px）。
    // 这是测试环境产物，真实用户没有；关掉以保证测量与产品一致。
    '--test-type',
    '--disable-infobars',
    '--new-window',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--disable-features=Translate,MediaRouter',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--autoplay-policy=no-user-gesture-required',
    '--auto-select-tab-capture-source-by-title=OmniCompare Capture Bench',
    '--enable-usermedia-screen-capturing',
    '--allow-http-screen-capture',
    `--window-size=${WIDTH},${HEIGHT}`,
    `--window-position=${POSITION}`,
    `--force-device-scale-factor=${DPR}`,
    url,
  ];
  return spawn(CHROME, chromeArgs, { stdio: 'ignore' });
}

async function bringToFront() {
  for (let i = 0; i < 20; i += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json();
      const target = targets.find((t) => t.type === 'page' && t.url.includes('/bench.html'));
      if (target?.webSocketDebuggerUrl) {
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          ws.onopen = resolve;
          ws.onerror = reject;
          setTimeout(() => reject(new Error('CDP 连接超时')), 3000);
        });
        ws.send(JSON.stringify({ id: 1, method: 'Page.bringToFront' }));
        await sleep(400);
        ws.close();
        return true;
      }
    } catch {
      /* Chrome 还没起 */
    }
    await sleep(500);
  }
  return false;
}

async function waitReport(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const state = await (await fetch(`http://127.0.0.1:${PORT}/__bench/state`)).json();
      if (state.report) return { report: state.report, recording: state.recording };
    } catch {
      /* 服务未就绪 */
    }
    await sleep(1000);
  }
  return null;
}

function ffprobe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe 失败：${r.stderr}`);
  return JSON.parse(r.stdout);
}

function fpsOf(rate) {
  const [a, b] = String(rate ?? '0/0').split('/').map(Number);
  return b ? Number((a / b).toFixed(2)) : 0;
}

function blurAt(file, seconds, width, height) {
  const r = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-ss', String(seconds), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:${height},blurdetect`, '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  const m = /blur mean:\s*([0-9.]+)/.exec(`${r.stdout}\n${r.stderr}`);
  return m ? Number(m[1]) : null;
}

function lumaFrames(file, name) {
  const statsName = `${name}-luma.txt`;
  const statsPath = path.join(runDir, statsName);
  spawnSync(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-i', file, '-an', '-vf', `signalstats,metadata=print:file=${statsName}`, '-f', 'null', '-'],
    { encoding: 'utf8', cwd: runDir },
  );
  if (!existsSync(statsPath)) return [];
  const lines = readFileSync(statsPath, 'utf8').split(/\r?\n/);
  const frames = [];
  for (let i = 0; i < lines.length; i += 1) {
    const t = /pts_time:([0-9.]+)/.exec(lines[i]);
    if (!t) continue;
    for (let j = i + 1; j <= Math.min(i + 6, lines.length - 1); j += 1) {
      const v = /signalstats\.YAVG=([0-9.]+)/.exec(lines[j]);
      if (v) {
        frames.push({ t: Number(t[1]), y: Number(v[1]) });
        break;
      }
    }
  }
  return frames;
}

function beepStarts(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-vn', '-af', 'silencedetect=noise=-30dB:d=0.05', '-f', 'null', '-'], {
    encoding: 'utf8',
  });
  const text = `${r.stdout}\n${r.stderr}`;
  return [...text.matchAll(/silence_end:\s*([0-9.]+)/g)].map((m) => Number(m[1]));
}

function syncOffsets(frames, beeps) {
  // 闪白：YAVG ≥ 225 的连续段起点（测试片底色远低于此）
  const flashes = [];
  let inFlash = false;
  for (const f of frames) {
    if (f.y >= 225 && !inFlash) {
      flashes.push(f.t);
      inFlash = true;
    } else if (f.y < 225) {
      inFlash = false;
    }
  }
  return flashes.slice(0, 2).map((t) => {
    const nearest = beeps.reduce((best, b) => (Math.abs(b - t) < Math.abs(best - t) ? b : best), beeps[0] ?? 0);
    return { flash: Number(t.toFixed(3)), beep: Number(nearest.toFixed(3)), offsetMs: Math.round((t - nearest) * 1000) };
  });
}

async function main() {
  console.log(`=== ${LABEL}：${MODE} ${WIDTH}x${HEIGHT} @${DPR}x ${DURATION}ms ===`);
  if (!existsSync(path.join(DIR, 'bench.js'))) throw new Error('缺少 bench.js，请先 bun build scripts/recording-bench/bench.ts --outfile scripts/recording-bench/bench.js --target browser');

  const server = startServer();
  await sleep(1200);
  const profile = path.join(os.tmpdir(), `omni-bench-${process.pid}`);
  rmSync(profile, { recursive: true, force: true });
  const chrome = launchChrome(profile);

  try {
    const front = await bringToFront();
    console.log(`  CDP 置前：${front ? 'ok' : '失败'}`);
    if (!front) throw new Error('无法把页面置前（后台标签会节流计时器）');

    const state = await waitReport(DURATION + 75_000);
    if (!state) throw new Error('等待录制报告超时');
    if (!state.report.ok) throw new Error(`页面报告失败：${state.report.error}`);
    if (!state.recording) throw new Error('没有收到成片');

    const recFile = state.recording;
    const probe = ffprobe(recFile);
    const video = probe.streams.find((s) => s.codec_type === 'video');
    const audio = probe.streams.find((s) => s.codec_type === 'audio');
    if (!video) throw new Error('成片没有视频流');

    const width = video.width;
    const height = video.height;
    const frames = lumaFrames(recFile, 'rec');
    const beeps = beepStarts(recFile);
    const sync = syncOffsets(frames, beeps);
    const recBlur = blurAt(recFile, 4, width, height);
    const srcBlur = blurAt(path.join(DIR, 'source.mp4'), 4, width, height);

    const result = {
      label: LABEL,
      mode: MODE,
      chrome: CHROME,
      report: state.report,
      output: {
        file: recFile,
        bytes: state.report.blob.bytes,
        durationS: Number(probe.format.duration),
        video: {
          codec: video.codec_name,
          width,
          height,
          avgFps: fpsOf(video.avg_frame_rate),
          bitrateBps: Number(video.bit_rate ?? 0),
          bitrateMbps: Number((Number(video.bit_rate ?? 0) / 1e6).toFixed(2)),
        },
        audio: audio
          ? {
              codec: audio.codec_name,
              sampleRate: Number(audio.sample_rate),
              channels: audio.channels,
              bitrateBps: Number(audio.bit_rate ?? 0),
            }
          : null,
        overallBitrateMbps: Number((Number(probe.format.bit_rate ?? 0) / 1e6).toFixed(2)),
      },
      canvas: state.report.crop,
      targetBitrateMbps: Number((state.report.meta.bitrate / 1e6).toFixed(2)),
      drawFps: state.report.drawFps,
      blur: { recording: recBlur, sourceAtSameSize: srcBlur },
      sync,
      heapMb: {
        before: state.report.heap.before === null ? null : Number((state.report.heap.before / 1024 / 1024).toFixed(1)),
        after: state.report.heap.after === null ? null : Number((state.report.heap.after / 1024 / 1024).toFixed(1)),
      },
      viewport: state.report.viewport,
      captureSettings: state.report.capture?.settings ?? null,
    };
    writeFileSync(path.join(runDir, 'analysis.json'), JSON.stringify(result, null, 2));

    console.log('\n--- 结果 ---');
    console.log(`成片：${width}x${height} ${video.codec_name} ${result.output.video.avgFps}fps ${result.output.video.bitrateMbps}Mbps`);
    console.log(`目标码率：${result.targetBitrateMbps}Mbps（实际/目标 ${(result.output.video.bitrateMbps / result.targetBitrateMbps).toFixed(2)}x）`);
    console.log(`音频：${audio ? `${audio.codec_name} ${audio.sample_rate}Hz ${audio.channels}ch` : '无'}`);
    console.log(`canvas 绘制：${result.drawFps}fps；模糊度 录制=${recBlur} 同尺寸源=${srcBlur}`);
    console.log(`音画偏移：${sync.map((s) => `${s.offsetMs}ms`).join(' / ') || '未检测到'}`);
    console.log(`文件：${(result.output.bytes / 1024 / 1024).toFixed(1)}MB / ${result.output.durationS}s`);
    console.log(`结果已写入 ${path.join(runDir, 'analysis.json')}`);
    return result;
  } finally {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      chrome.kill('SIGKILL');
    }
    server.kill();
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      /* Windows 可能还占着 Crashpad 文件，临时目录留给系统清理 */
    }
    await sleep(500);
  }
}

main().catch((err) => {
  console.error(`\n❌ ${err.message}`);
  process.exit(1);
});
