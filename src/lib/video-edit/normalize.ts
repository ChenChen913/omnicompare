/**
 * 剪辑配置的宽容归一化：磁盘数据、PATCH 请求、导入备份共用同一套判据。
 * 非法字段回落默认值，不因一个坏字段丢掉整份剪辑配置。
 */
import {
  EditClip,
  EditClipText,
  EditConfig,
  EditFontFamily,
  EditIntro,
  EditOutput,
  EditTextPosition,
  EditTextStyle,
  EditTransition,
  defaultClipText,
  defaultEditConfig,
  defaultEditTextStyle,
} from './types';

const HEX = /^#[0-9a-fA-F]{6}$/;
const SAFE_FILENAME = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8}$/;
const TRANSITIONS: EditTransition[] = ['none', 'fade', 'zoom', 'slide'];
const POSITIONS: EditTextPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];
const FAMILIES: EditFontFamily[] = ['sans', 'serif', 'mono'];

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value: unknown, max: number, fallback = ''): string {
  return typeof value === 'string' ? value.slice(0, max) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function color(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback;
}

function optionalNumber(value: unknown, min: number, max: number): number | null {
  const n = typeof value === 'number' ? value : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function normalizeTextStyle(raw: unknown, base = defaultEditTextStyle()): EditTextStyle {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    fontFamily: FAMILIES.includes(r.fontFamily as EditFontFamily)
      ? (r.fontFamily as EditFontFamily)
      : base.fontFamily,
    fontSize: Math.round(clamp(r.fontSize, 16, 160, base.fontSize)),
    fontWeight: r.fontWeight === 'normal' || r.fontWeight === 'bold' ? r.fontWeight : base.fontWeight,
    color: color(r.color, base.color),
    backgroundColor: color(r.backgroundColor, base.backgroundColor),
    backgroundOpacity: Math.round(clamp(r.backgroundOpacity, 0, 100, base.backgroundOpacity)),
    strokeColor: color(r.strokeColor, base.strokeColor),
    strokeWidth: clamp(r.strokeWidth, 0, 8, base.strokeWidth),
    shadow: bool(r.shadow, base.shadow),
    position: POSITIONS.includes(r.position as EditTextPosition)
      ? (r.position as EditTextPosition)
      : base.position,
    visible: bool(r.visible, base.visible),
  };
}

/**
 * 单片段样式是「部分覆盖」：只保留请求里明确给出的字段。
 * 不能在这里补全成整套样式，否则之后修改全局样式时，该片段会继续使用旧值，
 * 违背「未单独覆盖的字段跟随全局」。
 */
export function normalizeStyleOverride(raw: unknown): Partial<EditTextStyle> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: Partial<EditTextStyle> = {};
  if (FAMILIES.includes(r.fontFamily as EditFontFamily)) out.fontFamily = r.fontFamily as EditFontFamily;
  if (r.fontSize !== undefined) out.fontSize = Math.round(clamp(r.fontSize, 16, 160, 40));
  if (r.fontWeight === 'normal' || r.fontWeight === 'bold') out.fontWeight = r.fontWeight;
  if (HEX.test(String(r.color ?? ''))) out.color = color(r.color, '#ffffff');
  if (HEX.test(String(r.backgroundColor ?? ''))) out.backgroundColor = color(r.backgroundColor, '#000000');
  if (r.backgroundOpacity !== undefined) out.backgroundOpacity = Math.round(clamp(r.backgroundOpacity, 0, 100, 40));
  if (HEX.test(String(r.strokeColor ?? ''))) out.strokeColor = color(r.strokeColor, '#000000');
  if (r.strokeWidth !== undefined) out.strokeWidth = clamp(r.strokeWidth, 0, 8, 0);
  if (typeof r.shadow === 'boolean') out.shadow = r.shadow;
  if (POSITIONS.includes(r.position as EditTextPosition)) out.position = r.position as EditTextPosition;
  if (typeof r.visible === 'boolean') out.visible = r.visible;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeClipText(raw: unknown, base = defaultClipText()): EditClipText {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const style = normalizeStyleOverride(r.style);
  return {
    showModel: bool(r.showModel, base.showModel),
    showVersion: bool(r.showVersion, base.showVersion),
    showCost: bool(r.showCost, base.showCost),
    showDuration: bool(r.showDuration, base.showDuration),
    showRating: bool(r.showRating, base.showRating),
    showNotes: bool(r.showNotes, base.showNotes),
    note: str(r.note, 200, base.note),
    ...(style ? { style } : {}),
  };
}

export function normalizeClip(raw: unknown, fallbackText = defaultClipText()): EditClip | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const filename = typeof r.filename === 'string' ? r.filename : '';
  if (!SAFE_FILENAME.test(filename)) return null;
  return {
    filename,
    model: str(r.model, 80, '未命名模型'),
    modelVersion: str(r.modelVersion, 80),
    costUSD: optionalNumber(r.costUSD, 0, 1_000_000),
    durationMs: optionalNumber(r.durationMs, 0, 7 * 24 * 60 * 60 * 1000),
    rating: optionalNumber(r.rating, 0, 5),
    notes: str(r.notes, 500),
    prompt: str(r.prompt, 2000),
    start: clamp(r.start, 0, 24 * 60 * 60, 0),
    end: clamp(r.end, 0, 24 * 60 * 60, 0),
    enabled: bool(r.enabled, true),
    transition: TRANSITIONS.includes(r.transition as EditTransition)
      ? (r.transition as EditTransition)
      : 'fade',
    transitionDuration: clamp(r.transitionDuration, 0, 2, 0.5),
    text: normalizeClipText(r.text, fallbackText),
  };
}

export function normalizeIntro(raw: unknown): EditIntro {
  const base = defaultEditConfig().intro;
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    enabled: bool(r.enabled, base.enabled),
    duration: clamp(r.duration, 0.5, 10, base.duration),
    borderColor: color(r.borderColor, base.borderColor),
    borderWidth: clamp(r.borderWidth, 0, 20, base.borderWidth),
    topic: str(r.topic, 200, base.topic),
    showTopic: bool(r.showTopic, base.showTopic),
    showModelNames: bool(r.showModelNames, base.showModelNames),
  };
}

export function normalizeOutput(raw: unknown): EditOutput {
  const base = defaultEditConfig().output;
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  // MVP 固定 1080p30/H.264；请求其他值不静默回退，而是在导出前由 resolve 拒绝。
  return {
    width: r.width === 1920 ? 1920 : base.width,
    height: r.height === 1080 ? 1080 : base.height,
    fps: r.fps === 30 ? 30 : base.fps,
    format: 'mp4',
    videoCodec: 'h264',
    mute: bool(r.mute, base.mute),
    quality: 'high',
  };
}

/** 第一阶段只支持 1080p30 / MP4 / H.264；显式请求其他值给出 400，不静默回退 */
export function validateOutputRequest(raw: unknown): string | null {
  if (raw == null) return null;
  if (typeof raw !== 'object') return 'output 必须是对象';
  const r = raw as Record<string, unknown>;
  if (r.width != null && r.width !== 1920) return '当前版本只支持 1920 宽度（4K 导出尚未实现）';
  if (r.height != null && r.height !== 1080) return '当前版本只支持 1080 高度（4K 导出尚未实现）';
  if (r.fps != null && r.fps !== 30) return '当前版本只支持 30 FPS（60 FPS 导出尚未实现）';
  if (r.format != null && r.format !== 'mp4') return '当前版本只支持 MP4 容器';
  if (r.videoCodec != null && r.videoCodec !== 'h264') return '当前版本只支持 H.264 编码（H.265 尚未实现）';
  if (r.quality != null && r.quality !== 'high') return '当前版本只支持 high 质量档';
  if (r.mute != null && typeof r.mute !== 'boolean') return 'output.mute 必须是布尔值';
  return null;
}

/**
 * @param allowedFilenames 给定时只保留这些文件名（项目现存视频），用于打开剪辑
 *   工作台/导出前的失效引用清理；不传则只做格式校验（读取旧数据时）。
 */
export function normalizeEditConfig(raw: unknown, allowedFilenames?: Set<string>): EditConfig {
  const base = defaultEditConfig();
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const clips: EditClip[] = [];
  if (Array.isArray(r.clips)) {
    for (const item of r.clips) {
      const clip = normalizeClip(item);
      if (!clip) continue;
      if (allowedFilenames && !allowedFilenames.has(clip.filename)) continue;
      if (seen.has(clip.filename)) continue;
      seen.add(clip.filename);
      clips.push(clip);
      if (clips.length >= 12) break;
    }
  }
  return {
    version: 1,
    clips,
    intro: normalizeIntro(r.intro),
    textStyle: normalizeTextStyle(r.textStyle),
    progress: { show: bool((r.progress as Record<string, unknown> | undefined)?.show, base.progress.show) },
    defaultTransition: TRANSITIONS.includes(r.defaultTransition as EditTransition)
      ? (r.defaultTransition as EditTransition)
      : base.defaultTransition,
    defaultTransitionDuration: clamp(
      r.defaultTransitionDuration,
      0,
      2,
      base.defaultTransitionDuration,
    ),
    output: normalizeOutput(r.output),
    ...(typeof r.updatedAt === 'string' ? { updatedAt: r.updatedAt } : {}),
  };
}

/** 单片段最终样式 = 全局样式 + 片段覆盖 */
export function resolveClipStyle(global: EditTextStyle, clip: EditClip): EditTextStyle {
  return clip.text.style ? normalizeTextStyle({ ...global, ...clip.text.style }, global) : global;
}

/** 单片段文字行：只拼接已开启且有数据的字段；notes 单独一行 */
export function clipTextLines(clip: EditClip): string[] {
  const parts: string[] = [];
  if (clip.text.showModel) parts.push(clip.model || '未命名模型');
  if (clip.text.showVersion && clip.modelVersion) parts.push(clip.modelVersion);
  if (clip.text.showDuration && clip.durationMs != null) {
    const seconds = clip.durationMs / 1000;
    parts.push(seconds >= 60 ? `${(seconds / 60).toFixed(1)}min` : `${seconds.toFixed(1)}s`);
  }
  if (clip.text.showCost && clip.costUSD != null) parts.push(`$${clip.costUSD.toFixed(clip.costUSD < 1 ? 4 : 2)}`);
  if (clip.text.showRating && clip.rating != null) parts.push(`★ ${clip.rating.toFixed(1)}`);
  const lines = [parts.join(' · ')].filter(Boolean);
  const note = (clip.text.showNotes ? clip.text.note || clip.notes : '').trim();
  if (note) lines.push(note.slice(0, 120));
  return lines;
}
