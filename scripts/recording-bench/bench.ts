/**
 * 录制画质基线页面（不属于产品代码，仅用于可复现测量）
 *
 * display 模式走产品同款链路：getDisplayMedia(标签页) → 隐藏 video →
 * 按舞台物理位置裁切到 canvas → captureStream(60) + 捕获音轨 → createTabRecorder。
 * synthetic4k 模式不捕获屏幕，只把测试片画到 3840×2160 canvas，用来单独测
 * MediaRecorder / H.264 在 4K60 下的编码性能（不是屏幕捕获结果）。
 *
 * 页面只负责播放标准测试片、执行一次录制并把成片 POST 回本地测量服务。
 */
import {
  createTabRecorder,
  requestTabCapture,
  type RecorderMeta,
} from '../../src/lib/screen-recorder';

const params = new URLSearchParams(location.search);
const durationMs = Math.max(3000, Number(params.get('duration') ?? 12000));
const mode = params.get('mode') ?? 'display';
const stage = document.getElementById('stage') as HTMLDivElement;
const source = document.getElementById('src') as HTMLVideoElement;
const hud = document.getElementById('hud') as HTMLDivElement;

async function log(message: string): Promise<void> {
  hud.textContent = message;
  try {
    await fetch('/__bench/log', { method: 'POST', body: message });
  } catch {
    /* 服务未起时忽略 */
  }
}

async function post(path: string, body: Blob | string, type: string): Promise<Response> {
  return fetch(path, { method: 'POST', headers: { 'content-type': type }, body });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2) return;
  await new Promise<void>((resolve) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    setTimeout(resolve, 5000);
  });
}

function even(n: number): number {
  return Math.max(2, n - (n % 2));
}

interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Prepared {
  canvas: HTMLCanvasElement;
  canvasStream: MediaStream;
  mixed: MediaStream;
  crop: Crop;
  settings: Record<string, unknown>;
  displayStream: MediaStream | null;
  frames: () => number;
  stopDraw: () => void;
}

async function prepare(): Promise<Prepared> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas 2d 不可用');

  if (mode === 'synthetic4k') {
    canvas.width = 3840;
    canvas.height = 2160;
    let frames = 0;
    let raf = 0;
    const draw = () => {
      try {
        ctx.drawImage(source, 0, 0, source.videoWidth, source.videoHeight, 0, 0, canvas.width, canvas.height);
        frames += 1;
      } catch {
        /* 帧未就绪 */
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    const canvasStream = canvas.captureStream(60);
    const captured = (source as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
    const mixed = new MediaStream([...canvasStream.getVideoTracks(), ...(captured?.getAudioTracks() ?? [])]);
    return {
      canvas,
      canvasStream,
      mixed,
      crop: { x: 0, y: 0, width: 3840, height: 2160 },
      settings: {},
      displayStream: null,
      frames: () => frames,
      stopDraw: () => cancelAnimationFrame(raf),
    };
  }

  await log('请求标签页捕获');
  // 等窗口布局稳定：窗口刚打开时 capture surface 可能还是旧尺寸，
  // Chrome 会做 crop-and-scale，导致画面被拉伸/错位（实测踩到过）。
  await sleep(2000);
  const hires = params.get('hires') === '1';
  const stream = hires
    ? await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: Math.round(window.innerWidth * window.devicePixelRatio) },
          height: { ideal: Math.round(window.innerHeight * window.devicePixelRatio) },
          frameRate: { ideal: 60, max: 60 },
          cursor: 'never',
        } as MediaTrackConstraints,
        audio: true,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        systemAudio: 'include',
      } as DisplayMediaStreamOptions & { preferCurrentTab?: boolean; selfBrowserSurface?: string; systemAudio?: string })
    : await requestTabCapture();
  if (!stream) throw new Error('getDisplayMedia 未返回流（自动化授权失败或用户取消）');

  const cap = document.createElement('video');
  cap.muted = true;
  cap.playsInline = true;
  cap.srcObject = stream;
  cap.style.cssText = 'position:fixed;left:-100000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
  document.body.appendChild(cap);
  await cap.play().catch(() => {});
  if (cap.videoWidth === 0) {
    await new Promise<void>((resolve) => {
      cap.addEventListener('loadedmetadata', () => resolve(), { once: true });
      setTimeout(resolve, 1500);
    });
  }
  if (cap.videoWidth < 2 || cap.videoHeight < 2) throw new Error('捕获流没有有效画面');

  // 诊断：把“未裁切的捕获画面”存一张 PNG，用于确认捕获面是否混入浏览器 UI
  {
    const full = document.createElement('canvas');
    full.width = cap.videoWidth;
    full.height = cap.videoHeight;
    full.getContext('2d')?.drawImage(cap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => full.toBlob(resolve, 'image/png'));
    if (blob) await post('/__bench/upload?name=capture-full', blob, 'image/png');
  }

  const settings = (stream.getVideoTracks()[0]?.getSettings() ?? {}) as Record<string, unknown>;
  const vw = cap.videoWidth;
  const vh = cap.videoHeight;
  const rect = stage.getBoundingClientRect();
  const sx = vw / Math.max(1, window.innerWidth);
  const sy = vh / Math.max(1, window.innerHeight);
  const crop: Crop = {
    x: Math.max(0, Math.round(rect.left * sx)),
    y: Math.max(0, Math.round(rect.top * sy)),
    width: 0,
    height: 0,
  };
  crop.width = even(Math.min(vw - crop.x, Math.round(rect.width * sx)));
  crop.height = even(Math.min(vh - crop.y, Math.round(rect.height * sy)));

  canvas.width = crop.width;
  canvas.height = crop.height;
  let frames = 0;
  let raf = 0;
  const draw = () => {
    try {
      ctx.drawImage(cap, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
      frames += 1;
    } catch {
      /* 帧未就绪 */
    }
    raf = requestAnimationFrame(draw);
  };
  draw();

  const canvasStream = canvas.captureStream(60);
  const mixed = new MediaStream([...canvasStream.getVideoTracks(), ...stream.getAudioTracks()]);
  return {
    canvas,
    canvasStream,
    mixed,
    crop,
    settings,
    displayStream: stream,
    frames: () => frames,
    stopDraw: () => cancelAnimationFrame(raf),
  };
}

async function main(): Promise<void> {
  await log('等待测试片');
  await waitVideoReady(source);
  source.muted = false;
  source.volume = 1;
  source.currentTime = 0;
  await source.play();

  const prepared = await prepare();
  const created = createTabRecorder(prepared.mixed);
  if (!created) throw new Error('MediaRecorder 创建失败');
  const meta: RecorderMeta = created.meta;

  const chunks: Blob[] = [];
  created.recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    created.recorder.onstop = () => resolve();
  });

  const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const heapBefore = memory?.usedJSHeapSize ?? null;

  await log('开始录制');
  const t0 = performance.now();
  created.recorder.start(1000);
  await sleep(durationMs);
  created.recorder.stop();
  await stopped;
  const elapsed = performance.now() - t0;
  const frames = prepared.frames();
  prepared.stopDraw();
  const heapAfter = memory?.usedJSHeapSize ?? null;

  const blob = new Blob(chunks, { type: meta.mimeType || 'video/webm' });
  await log(`上传成片 ${(blob.size / 1024 / 1024).toFixed(1)}MB`);
  await post('/__bench/upload', blob, blob.type || 'application/octet-stream');

  prepared.displayStream?.getTracks().forEach((t) => t.stop());
  prepared.canvasStream.getTracks().forEach((t) => t.stop());

  const report = {
    ok: true,
    mode,
    userAgent: navigator.userAgent,
    durationMs,
    elapsedMs: Math.round(elapsed),
    viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
    capture: prepared.displayStream
      ? {
          width: typeof prepared.settings.width === 'number' ? prepared.settings.width : null,
          height: typeof prepared.settings.height === 'number' ? prepared.settings.height : null,
          settings: prepared.settings,
        }
      : null,
    stage: (() => {
      const r = stage.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, cssWidth: stage.clientWidth, cssHeight: stage.clientHeight };
    })(),
    crop: prepared.crop,
    meta,
    blob: { bytes: blob.size, type: blob.type },
    drawFrames: frames,
    drawFps: Number((frames / (elapsed / 1000)).toFixed(1)),
    heap: { before: heapBefore, after: heapAfter },
  };
  await post('/__bench/report', JSON.stringify(report), 'application/json');
  await log('完成');
}

main().catch(async (err) => {
  const message = err instanceof Error ? err.message : String(err);
  await post('/__bench/report', JSON.stringify({ ok: false, error: message }), 'application/json').catch(() => {});
  await log(`失败：${message}`);
});
