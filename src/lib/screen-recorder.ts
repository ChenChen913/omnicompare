/**
 * 应用内录屏：捕获当前标签页 + MediaRecorder 生成 WebM。
 *
 * 为什么用 getDisplayMedia 而不是 DOM 录制：
 * - 浏览器没有"录制 DOM 节点"的标准 API；getDisplayMedia 是唯一能拿到
 *   包含 WebGL/iframe 合成结果的像素流的方式。
 * - preferCurrentTab 让 Chrome 直接选中当前标签页，用户少点一步。
 *
 * 兼容与降级：
 * - 非安全上下文（http + 局域网 IP）没有 mediaDevices，返回 null；
 * - 用户拒绝/浏览器不支持时返回 null，调用方继续进入录制舞台（用 OBS 兜底）。
 */

type CaptureOptions = DisplayMediaStreamOptions & {
  preferCurrentTab?: boolean;
  selfBrowserSurface?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
  video?: MediaTrackConstraints & { cursor?: 'always' | 'motion' | 'never' };
};

/** 捕获请求的目标尺寸：CSS 像素 × DPR，得到屏幕物理像素；DPR 非法时按 1 处理 */
export function captureTargetSize(cssWidth: number, cssHeight: number, dpr = 1) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return {
    width: Math.max(1, Math.round(cssWidth * ratio)),
    height: Math.max(1, Math.round(cssHeight * ratio)),
  };
}

/** 捕获当前标签页（含标签页音频）；失败/超时返回 null，不抛错 */
export async function requestTabCapture(timeoutMs = 10000): Promise<MediaStream | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) return null;

  // Windows 缩放 125%/150% 时，Chrome 默认按 CSS 像素给捕获面（例如 1350×616），
  // 成片分辨率会明显低于屏幕物理像素。这里按「CSS 尺寸 × DPR」给 ideal 约束：
  // 100% 缩放下与原来一致；高 DPI 下实测能把捕获面提升到物理像素（2028×878）。
  // 仍不写死宽高：浏览器给不了时会自动缩放，不会失败。
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const { width: targetWidth, height: targetHeight } = captureTargetSize(
    typeof window === 'undefined' ? 1920 : window.innerWidth,
    typeof window === 'undefined' ? 1080 : window.innerHeight,
    dpr,
  );
  const options: CaptureOptions = {
    video: {
      width: { ideal: targetWidth },
      height: { ideal: targetHeight },
      frameRate: { ideal: 60, max: 60 },
      cursor: 'never',
    },
    audio: true,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    systemAudio: 'include',
  };

  let pending: Promise<MediaStream>;
  try {
    pending = navigator.mediaDevices.getDisplayMedia(options);
  } catch {
    return null;
  }

  const timeout = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), timeoutMs);
  });

  const result = await Promise.race([pending, timeout]);
  if (result === null) {
    // 超时后用户仍可能授权：拿到流立刻关掉，避免摄像头指示灯常亮
    pending
      .then((stream) => stream.getTracks().forEach((t) => t.stop()))
      .catch(() => {});
    return null;
  }
  // 部分 Chrome 版本会忽略 getDisplayMedia 里的 cursor 约束，捕获后再 apply 一次
  try {
    await result.getVideoTracks()[0]?.applyConstraints({ cursor: 'never' } as unknown as MediaTrackConstraints);
  } catch {}
  return result;
}

/**
 * 选一个当前浏览器支持的编码。
 *
 * 默认 H.264/AAC MP4：真实标签页实测同目标码率下，H.264 的实际输出约为
 * VP9 的 2–3 倍（1080p60 目标 15Mbps → 实际 35Mbps），且 MP4 带 mp4a 音轨，
 * 剪辑软件兼容性也更好。只有 MP4 不可用时才回落 WebM VP9/Opus。
 */
export function pickRecordingMime(hasAudio = true): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const mp4WithAudio = [
    'video/mp4;codecs=avc1.640033,mp4a.40.2',
    'video/mp4;codecs=avc1.64002A,mp4a.40.2',
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  ];
  const mp4VideoOnly = [
    'video/mp4;codecs=avc1.640033',
    'video/mp4;codecs=avc1.64002A',
    'video/mp4;codecs=avc1.640028',
    'video/mp4;codecs=avc1.42E01E',
  ];
  const webmWithAudio = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const webmVideoOnly = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const candidates = hasAudio
    ? [...mp4WithAudio, ...webmWithAudio]
    : [...mp4VideoOnly, ...webmVideoOnly];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

/** 录制的实际参数（用于 UI 展示与清晰度诊断） */
export interface RecorderMeta {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  mimeType: string;
}

export interface CreatedRecorder {
  recorder: MediaRecorder;
  meta: RecorderMeta;
}

/** 目标码率：H.264 硬件编码器实际输出通常高于目标，所以按 0.20 bit/像素/帧 给；
 *  VP9 实际只有目标的 30–50%，按 0.25 给。下限 20Mbps、上限 H.264 50Mbps / VP9 80Mbps。 */
export function recordingBitrate(width: number, height: number, fps: number, mimeType: string): number {
  const isMp4 = mimeType.includes('mp4') || mimeType.includes('avc1');
  const bpp = isMp4 ? 0.2 : 0.25;
  const min = 20_000_000;
  const max = isMp4 ? 50_000_000 : 80_000_000;
  return Math.round(Math.min(max, Math.max(min, width * height * fps * bpp)));
}

/** 根据流参数推导录制规格；预览和真正创建录制器共用，避免两处公式漂移 */
export function estimateRecorderMeta(stream: MediaStream): RecorderMeta {
  const settings = stream.getVideoTracks()[0]?.getSettings();
  const width = Math.max(1, Number(settings?.width) || 1920);
  const height = Math.max(1, Number(settings?.height) || 1080);
  const fps = Math.min(60, Math.max(15, Number(settings?.frameRate) || 60));
  const mimeType = pickRecordingMime(stream.getAudioTracks().length > 0);
  return { width, height, fps, bitrate: recordingBitrate(width, height, fps, mimeType), mimeType };
}

/** 创建录制器；不支持的浏览器返回 null */
export function createTabRecorder(stream: MediaStream): CreatedRecorder | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const meta = estimateRecorderMeta(stream);
  try {
    const recorder = new MediaRecorder(stream, {
      ...(meta.mimeType ? { mimeType: meta.mimeType } : {}),
      videoBitsPerSecond: meta.bitrate,
      audioBitsPerSecond: 192_000,
    });
    return { recorder, meta };
  } catch {
    return null;
  }
}

/** 触发浏览器下载（WebM） */
export function downloadRecording(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** 录制文件名：omnicompare-20261021-093012.mp4 / .webm（按实际编码选择扩展名） */
export function recordingFilename(mimeType = 'video/webm', now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  return [
    'omnicompare',
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
  ].join('-') + `.${ext}`;
}
