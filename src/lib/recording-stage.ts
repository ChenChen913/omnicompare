/**
 * 录制舞台的纯计算：把标签页捕获画面按舞台 DOM 位置裁到 canvas。
 *
 * 抽出来的原因：这段数学同时依赖捕获流尺寸、视口尺寸与舞台 rect，
 * 是「成片分辨率不对/裁歪」最容易出错的地方；独立成纯函数后可以
 * 不启浏览器直接覆盖 DPR、窗口缩放、边界裁剪等场景。
 */

export interface StageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface StageCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StageCropInput {
  /** 捕获流视频像素宽高（video.videoWidth / videoHeight） */
  videoWidth: number;
  videoHeight: number;
  /** 页面 CSS 视口宽高（window.innerWidth / innerHeight） */
  viewportWidth: number;
  viewportHeight: number;
  /** 舞台在页面中的 CSS rect（wallRef.getBoundingClientRect()） */
  stageRect: StageRect;
}

/**
 * 返回舞台在捕获画面中的像素裁切区域；无效时返回 null。
 *
 * - 捕获面是物理像素（高 DPI 下已由 requestTabCapture 请求），所以
 *   `videoWidth / innerWidth` 就是 CSS→捕获像素的比例；
 * - 宽高向下取偶，避免 H.264 编码器拒绝奇数尺寸或补黑边；
 * - 小于 16px 视为舞台尚未布局完成，调用方应放弃本次开录。
 */
export function computeStageCrop({
  videoWidth,
  videoHeight,
  viewportWidth,
  viewportHeight,
  stageRect,
}: StageCropInput): StageCrop | null {
  if (!(videoWidth >= 2) || !(videoHeight >= 2)) return null;
  const sx = videoWidth / Math.max(1, viewportWidth);
  const sy = videoHeight / Math.max(1, viewportHeight);
  const x = Math.max(0, Math.min(videoWidth - 2, Math.round(stageRect.left * sx)));
  const y = Math.max(0, Math.min(videoHeight - 2, Math.round(stageRect.top * sy)));
  const rawW = Math.min(videoWidth - x, Math.round(stageRect.width * sx));
  const rawH = Math.min(videoHeight - y, Math.round(stageRect.height * sy));
  const width = Math.max(2, rawW - (rawW % 2));
  const height = Math.max(2, rawH - (rawH % 2));
  if (width < 16 || height < 16) return null;
  return { x, y, width, height };
}

/**
 * 空格暂停时的录制器动作：内容正在播放且录制中 → 暂停；内容已暂停且录制器
 * 处于 paused → 恢复；其余情况不动。抽成纯函数便于覆盖「只暂停一边」的竞态。
 */
export type RecorderState = 'inactive' | 'recording' | 'paused';

export function shouldToggleRecorderPause(
  state: RecorderState,
  contentPlaying: boolean,
): 'pause' | 'resume' | null {
  if (state === 'recording' && contentPlaying) return 'pause';
  if (state === 'paused' && !contentPlaying) return 'resume';
  return null;
}
