/**
 * 服务端 FFmpeg 合成（MVP）：
 * - 每个片段按入/出点裁切，统一到 1920×1080 / 30fps / yuv420p；
 * - 四宫格静态片头（首帧 + 红色边框 + 模型名）；
 * - 片段间支持 none / fade / zoom / slide，音频同步交叉淡化；
 * - 文字图层用 drawtext 真正烧进成片；
 * - 底部片段进度指示器按最终时间轴绘制。
 *
 * 安全边界：所有参数来自归一化后的枚举/数字/受限文本；ffmpeg 用 spawn 参数数组，
 * 不经过 shell；文件只允许项目 files/ 下、由清单记录的视频文件名。
 */
import { spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { Project, ContentItem } from '@/lib/types';
import { projectFilesDir } from '@/lib/project-store';
import {
  EditConfig,
  EditFontFamily,
  EditTextPosition,
  EditTextStyle,
  defaultEditTextStyle,
} from './types';
import { clipTextLines, resolveClipStyle } from './normalize';
import { buildTimeline, TimelineSegment } from './timeline';

export const OUTPUT_WIDTH = 1920;
export const OUTPUT_HEIGHT = 1080;
export const OUTPUT_FPS = 30;

const FFMPEG = process.env.OMNI_FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.OMNI_FFPROBE_PATH || 'ffprobe';

const FONT_SETS: Record<EditFontFamily, string[]> = {
  sans: [
    process.env.OMNI_EDIT_FONT,
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/msyhbd.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  ].filter((p): p is string => Boolean(p)),
  serif: [
    process.env.OMNI_EDIT_FONT_SERIF,
    'C:/Windows/Fonts/simsun.ttc',
    'C:/Windows/Fonts/simhei.ttf',
    '/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
  ].filter((p): p is string => Boolean(p)),
  mono: [
    process.env.OMNI_EDIT_FONT_MONO,
    'C:/Windows/Fonts/consola.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
  ].filter((p): p is string => Boolean(p)),
};

/** 粗体候选：没有粗体字库时回落常规字体，不阻断导出。 */
const FONT_BOLD_SETS: Record<EditFontFamily, string[]> = {
  sans: [
    process.env.OMNI_EDIT_FONT_BOLD,
    'C:/Windows/Fonts/msyhbd.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ].filter((p): p is string => Boolean(p)),
  serif: [
    process.env.OMNI_EDIT_FONT_SERIF_BOLD,
    'C:/Windows/Fonts/simhei.ttf',
    '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
  ].filter((p): p is string => Boolean(p)),
  mono: [
    process.env.OMNI_EDIT_FONT_MONO_BOLD,
    'C:/Windows/Fonts/consolab.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
  ].filter((p): p is string => Boolean(p)),
};

export class EditError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'EditError';
    this.code = code;
  }
}

let toolsCheck: Promise<void> | null = null;

/** 导出前预检：ffmpeg/ffprobe 缺失时给出可操作的错误，而不是等任务失败成一句 exit code */
export function checkMediaTools(): Promise<void> {
  if (!toolsCheck) {
    toolsCheck = (async () => {
      try {
        await runProcess(FFMPEG, ['-version']);
        await runProcess(FFPROBE, ['-version']);
      } catch {
        toolsCheck = null;
        throw new EditError(
          'ffmpeg_missing',
          '服务器未安装 FFmpeg/ffprobe。请安装 FFmpeg，或设置 OMNI_FFMPEG_PATH / OMNI_FFPROBE_PATH。',
        );
      }
    })();
  }
  return toolsCheck;
}

export interface MediaProbe {
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  videoCodec: string;
}

export interface EditSegmentPlan {
  kind: 'intro' | 'clip';
  clipIndex?: number;
  filename?: string;
  /** 原始视频入点（秒） */
  sourceStart: number;
  duration: number;
  /** 源文件是否有音轨；无音轨时用 anullsrc 补静音 */
  hasAudio: boolean;
  /** 在最终时间轴上的起点（含片头与转场重叠） */
  timelineStart: number;
  transition: TimelineSegment['transition'];
  transitionDuration: number;
}

export interface EditPlan {
  projectId: string;
  segments: EditSegmentPlan[];
  totalDuration: number;
  config: EditConfig;
  outputPath: string;
  workDir: string;
}

export interface ProgressInfo {
  /** 0-100 */
  percent: number;
  outTime: number;
}

function runProcess(
  bin: string,
  args: string[],
  opts: { cwd?: string; onProgress?: (info: ProgressInfo, total: number) => void; totalDuration?: number; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      fn();
    };
    if (opts.timeoutMs && opts.timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill('SIGKILL');
        } catch {
          /* 已退出 */
        }
      }, opts.timeoutMs);
    }
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
      if (!opts.onProgress) return;
      // ffmpeg -progress pipe:1：out_time_us 是微秒；老版本只有 out_time_ms（同样是微秒）
      const match = /out_time_(?:us|ms)=(\d+)/g;
      let last: RegExpExecArray | null = null;
      for (let m = match.exec(chunk); m; m = match.exec(chunk)) last = m;
      if (last) {
        const seconds = Number(last[1]) / 1_000_000;
        const total = opts.totalDuration ?? 0;
        const percent = total > 0 ? Math.min(99, Math.max(0, (seconds / total) * 100)) : 0;
        opts.onProgress({ percent, outTime: seconds }, total);
      }
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
    });
    child.on('error', (err) => finish(() => reject(err)));
    child.on('close', (code, signal) => {
      finish(() => {
        if (timedOut) {
          reject(new EditError('timeout', `${bin} 执行超时`));
        } else if (opts.signal?.aborted || signal === 'SIGKILL') {
          reject(new EditError('cancelled', '导出已取消'));
        } else if (code === 0) {
          resolve({ stdout, stderr });
        } else {
          reject(new EditError('ffmpeg_failed', stderr.trim() || `${bin} 退出码 ${code}`));
        }
      });
    });
    if (opts.signal) {
      const abort = () => {
        try {
          child.kill('SIGKILL');
        } catch {
          /* 已退出 */
        }
      };
      if (opts.signal.aborted) abort();
      else opts.signal.addEventListener('abort', abort, { once: true });
    }
  });
}

export function videoItems(project: Project): Extract<ContentItem, { kind: 'video' }>[] {
  return project.items.filter((it): it is Extract<ContentItem, { kind: 'video' }> => it.kind === 'video');
}

/** 只解析项目内清单登记过的安全文件名，返回绝对路径 */
export async function resolveProjectVideo(project: Project, filename: string): Promise<string> {
  const item = videoItems(project).find((it) => it.file.filename === filename);
  if (!item) throw new EditError('missing_video', `视频已不在项目中：${filename}`);
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8}$/.test(filename)) {
    throw new EditError('bad_filename', `视频文件名非法：${filename}`);
  }
  const dir = path.resolve(projectFilesDir(project.id));
  const absolute = path.resolve(dir, filename);
  if (!absolute.startsWith(`${dir}${path.sep}`)) throw new EditError('bad_filename', '视频路径越界');
  const stat = await fsp.stat(absolute).catch(() => null);
  if (!stat?.isFile()) throw new EditError('missing_video', `视频文件不存在：${filename}`);
  return absolute;
}

export async function probeMedia(file: string): Promise<MediaProbe> {
  const { stdout } = await runProcess(FFPROBE, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_streams',
    '-show_format',
    file,
  ], { timeoutMs: 20_000 });
  let parsed: {
    streams?: Array<Record<string, unknown>>;
    format?: Record<string, unknown>;
  };
  try {
    parsed = JSON.parse(stdout) as typeof parsed;
  } catch {
    throw new EditError('probe_failed', '无法解析视频媒体信息');
  }
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  if (!video) throw new EditError('not_video', '文件没有视频流，不能参与剪辑');
  const duration = Number(parsed.format?.duration ?? video.duration ?? 0);
  if (!(duration > 0)) throw new EditError('bad_duration', '视频时长无效');
  const rate = String(video.avg_frame_rate ?? video.r_frame_rate ?? '30/1');
  const [num, den] = rate.split('/').map(Number);
  return {
    duration,
    width: Number(video.width) || 0,
    height: Number(video.height) || 0,
    fps: den > 0 ? num / den : 30,
    hasAudio: Boolean(audio),
    videoCodec: String(video.codec_name ?? ''),
  };
}

interface FontBundle {
  regular: Record<EditFontFamily, string>;
  bold: Record<EditFontFamily, string>;
}

async function copyFonts(workDir: string): Promise<FontBundle> {
  const regular = {} as Record<EditFontFamily, string>;
  let fallback: string | null = null;
  for (const family of ['sans', 'serif', 'mono'] as const) {
    for (const candidate of FONT_SETS[family]) {
      const stat = await fsp.stat(candidate).catch(() => null);
      if (!stat?.isFile()) continue;
      const name = `font-${family}.ttf`;
      await fsp.copyFile(candidate, path.join(workDir, name));
      regular[family] = name;
      if (!fallback) fallback = name;
      break;
    }
  }
  if (!fallback) {
    throw new EditError(
      'font_missing',
      '找不到可用字体：请设置 OMNI_EDIT_FONT，或在 Docker 镜像中安装 fonts-noto-cjk。',
    );
  }
  for (const family of ['sans', 'serif', 'mono'] as const) {
    if (regular[family]) continue;
    const name = `font-${family}.ttf`;
    await fsp.copyFile(path.join(workDir, fallback), path.join(workDir, name));
    regular[family] = name;
  }

  const bold = {} as Record<EditFontFamily, string>;
  for (const family of ['sans', 'serif', 'mono'] as const) {
    let copied: string | null = null;
    for (const candidate of FONT_BOLD_SETS[family]) {
      const stat = await fsp.stat(candidate).catch(() => null);
      if (!stat?.isFile()) continue;
      const name = `font-${family}-bold.ttf`;
      await fsp.copyFile(candidate, path.join(workDir, name));
      bold[family] = name;
      copied = name;
      break;
    }
    if (!copied) {
      const name = `font-${family}-bold.ttf`;
      await fsp.copyFile(path.join(workDir, regular[family]), path.join(workDir, name));
      bold[family] = name;
    }
  }
  // 统一再放一份 font.ttf，兼容片头与旧调用
  await fsp.copyFile(path.join(workDir, regular.sans), path.join(workDir, 'font.ttf'));
  return { regular, bold };
}

function ffColor(hex: string): string {
  return `0x${hex.replace('#', '')}`;
}

function positionExpr(position: EditTextPosition, margin = 48): { x: string; y: string } {
  switch (position) {
    case 'top-left':
      return { x: String(margin), y: String(margin) };
    case 'top-center':
      return { x: '(w-text_w)/2', y: String(margin) };
    case 'top-right':
      return { x: `w-text_w-${margin}`, y: String(margin) };
    case 'bottom-center':
      return { x: '(w-text_w)/2', y: `h-text_h-${margin}` };
    case 'bottom-right':
      return { x: `w-text_w-${margin}`, y: `h-text_h-${margin}` };
    case 'bottom-left':
    default:
      return { x: String(margin), y: `h-text_h-${margin}` };
  }
}

function drawtextOptions(style: EditTextStyle, textFile: string, fontFile = 'font.ttf'): string {
  const { x, y } = positionExpr(style.position);
  const parts = [
    `fontfile=${fontFile}`,
    `textfile=${textFile}`,
    'expansion=none',
    `fontsize=${Math.round(style.fontSize)}`,
    `fontcolor=${ffColor(style.color)}`,
    `x=${x}`,
    `y=${y}`,
    'line_spacing=10',
    `box=1`,
    `boxcolor=${ffColor(style.backgroundColor)}@${(style.backgroundOpacity / 100).toFixed(2)}`,
    'boxborderw=16',
  ];
  if (style.strokeWidth > 0) {
    parts.push(`borderw=${style.strokeWidth}`, `bordercolor=${ffColor(style.strokeColor)}`);
  }
  if (style.shadow) parts.push('shadowcolor=black@0.55', 'shadowx=2', 'shadowy=2');
  return `drawtext=${parts.join(':')}`;
}

async function writeTextFile(dir: string, name: string, lines: string[]): Promise<string> {
  await fsp.writeFile(path.join(dir, name), lines.join('\n'), 'utf8');
  return name;
}

function transitionName(kind: TimelineSegment['transition']): string {
  switch (kind) {
    case 'zoom':
      return 'zoomin';
    case 'slide':
      return 'slideleft';
    case 'fade':
    default:
      return 'fade';
  }
}

/**
 * 把片段按「无转场」切成组：组内 concat，组间 xfade/acrossfade。
 * 这样「无转场」是真正的直接切换，而不是用 40ms 淡入冒充。
 */
function segmentGroups(segments: EditSegmentPlan[]): EditSegmentPlan[][] {
  const groups: EditSegmentPlan[][] = [];
  let current: EditSegmentPlan[] = [];
  segments.forEach((segment, index) => {
    if (index > 0 && segment.transitionDuration > 0) {
      if (current.length) groups.push(current);
      current = [segment];
    } else {
      current.push(segment);
    }
  });
  if (current.length) groups.push(current);
  return groups;
}

function groupDuration(group: EditSegmentPlan[]): number {
  return group.reduce((sum, s) => sum + s.duration, 0);
}

/** 生成最终 filter_complex（导出给测试脚本） */
export function buildFinalFilter(
  segments: EditSegmentPlan[],
  config: EditConfig,
  textFiles: string[],
  fonts: Record<EditFontFamily, string> = { sans: 'font.ttf', serif: 'font.ttf', mono: 'font.ttf' },
  boldFonts: Record<EditFontFamily, string> = fonts,
): { filter: string; totalDuration: number; videoLabel: string; audioLabel: string } {
  const parts: string[] = [];
  const groups = segmentGroups(segments);
  const groupVideoLabels: string[] = [];
  const groupAudioLabels: string[] = [];

  segments.forEach((segment, index) => {
    const inputIndex = index;
    const dur = segment.duration.toFixed(3);
    const isIntro = segment.kind === 'intro';
    if (isIntro) {
      parts.push(
        `[${inputIndex}:v]scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:force_original_aspect_ratio=decrease,` +
          `pad=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=0x0b0b0b,setsar=1,fps=${OUTPUT_FPS},` +
          `format=yuv420p,trim=duration=${dur},setpts=PTS-STARTPTS,settb=1/${OUTPUT_FPS}[v${index}]`,
      );
    } else {
      parts.push(
        `[${inputIndex}:v]scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:force_original_aspect_ratio=decrease,` +
          `pad=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=0x0b0b0b,setsar=1,fps=${OUTPUT_FPS},` +
          `format=yuv420p,trim=duration=${dur},setpts=PTS-STARTPTS,settb=1/${OUTPUT_FPS}[v${index}base]`,
      );
      let label = `[v${index}base]`;
      if (segment.clipIndex != null) {
        const clip = config.clips[segment.clipIndex];
        if (clip) {
          const style = resolveClipStyle(config.textStyle, clip);
          const lines = clipTextLines(clip);
          if (style.visible && lines.length > 0) {
            const textFile = textFiles[segment.clipIndex] ?? `clip-${segment.clipIndex}.txt`;
            const fontFile =
              style.fontWeight === 'bold'
                ? boldFonts[style.fontFamily] ?? fonts[style.fontFamily] ?? fonts.sans
                : fonts[style.fontFamily] ?? fonts.sans;
            parts.push(`${label}${drawtextOptions(style, textFile, fontFile)}[v${index}]`);
            label = `[v${index}]`;
          }
        }
      }
      if (label === `[v${index}base]`) {
        parts.push(`${label}null[v${index}]`);
        label = `[v${index}]`;
      }
    }

    // 无音轨片段补静音，保证 concat/acrossfade 的流数量一致
    if (segment.kind === 'intro' || segment.hasAudio) {
      parts.push(
        `[${inputIndex}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,` +
          `apad=pad_dur=${dur},atrim=duration=${dur}[a${index}]`,
      );
    } else {
      parts.push(
        `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${dur},asetpts=PTS-STARTPTS[a${index}]`,
      );
    }
  });

  // 按 segment 索引收集每组的视频/音频标签；组内 concat
  let cursor = 0;
  for (const group of groups) {
    const start = cursor;
    cursor += group.length;
    const vLabels = group.map((_, i) => `[v${start + i}]`).join('');
    const aLabels = group.map((_, i) => `[a${start + i}]`).join('');
    if (group.length === 1) {
      groupVideoLabels.push(`v${start}`);
      groupAudioLabels.push(`a${start}`);
    } else {
      parts.push(`${vLabels}concat=n=${group.length}:v=1:a=0,settb=1/${OUTPUT_FPS}[gv${start}]`);
      parts.push(`${aLabels}concat=n=${group.length}:v=0:a=1[ga${start}]`);
      groupVideoLabels.push(`gv${start}`);
      groupAudioLabels.push(`ga${start}`);
    }
  }

  let videoLabel = groupVideoLabels[0];
  let audioLabel = groupAudioLabels[0];
  let accumulated = groups[0] ? groupDuration(groups[0]) : 0;
  for (let gi = 1; gi < groups.length; gi += 1) {
    const next = groups[gi];
    const segment = next[0];
    const td = Math.max(0.001, segment.transitionDuration);
    const offset = Math.max(0, accumulated - td);
    const outV = `xv${gi}`;
    const outA = `xa${gi}`;
    parts.push(
      `[${videoLabel}][${groupVideoLabels[gi]}]xfade=transition=${transitionName(segment.transition)}:duration=${td.toFixed(3)}:offset=${offset.toFixed(3)}[${outV}]`,
    );
    parts.push(`[${audioLabel}][${groupAudioLabels[gi]}]acrossfade=d=${td.toFixed(3)}:c1=tri:c2=tri[${outA}]`);
    videoLabel = outV;
    audioLabel = outA;
    accumulated += groupDuration(next) - td;
  }

  // 底部进度条（可选）：只统计正式片段（片头不计入），按最终时间轴画每一段的进度
  if (config.progress.show) {
    const progressSegments = segments.filter((s) => s.kind === 'clip');
    const margin = 80;
    const trackW = OUTPUT_WIDTH - margin * 2;
    const per = trackW / Math.max(1, progressSegments.length);
    const y = OUTPUT_HEIGHT - 42;
    const progressStart = progressSegments[0]?.timelineStart ?? 0;
    const showAt = `enable='gte(t,${progressStart.toFixed(3)})'`;
    // 片头期间不显示进度条，与浏览器预览保持一致
    parts.push(`[${videoLabel}]drawbox=x=${margin}:y=${y}:w=${trackW}:h=5:color=white@0.22:t=fill:${showAt}[pg0]`);
    let last = 'pg0';
    progressSegments.forEach((segment, index) => {
      const segStart = segment.timelineStart;
      const segEnd = segStart + segment.duration;
      const x = Math.round(margin + index * per);
      const w = Math.max(8, Math.round(per - 8));
      const next = `pg${index + 1}`;
      // w 表达式使用 t：当前段内按进度增长，结束后归零；已结束段改画一个小方点
      const widthExpr = `if(lt(t,${segStart.toFixed(3)}),0,if(lt(t,${segEnd.toFixed(3)}),(t-${segStart.toFixed(3)})/${segment.duration.toFixed(3)}*${w},0))`;
      parts.push(
        `[${last}]drawbox=x=${x}:y=${y}:w='${widthExpr}':h=5:color=white@0.92:t=fill:${showAt}[${next}bar]`,
      );
      const dotX = Math.round(x + w / 2 - 3);
      parts.push(
        `[${next}bar]drawbox=x=${dotX}:y=${y - 1}:w=6:h=7:color=white@0.92:t=fill:enable='gte(t,${segEnd.toFixed(3)})'[${next}]`,
      );
      last = next;
    });
    videoLabel = last;
  }

  return {
    filter: parts.join(';'),
    totalDuration: segments.reduce((sum, s) => sum + s.duration, 0) -
      segments.reduce((sum, s, i) => sum + (i > 0 ? s.transitionDuration : 0), 0),
    videoLabel,
    audioLabel,
  };
}

/** 片头首帧：取每个参与片段入点处的一帧，统一缩放到 960×540 */
async function extractIntroFrames(
  plan: EditPlan,
  workDir: string,
): Promise<string[]> {
  const clips = plan.segments.filter((s) => s.kind === 'clip').slice(0, 4);
  const names: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    const name = `intro-frame-${i}.jpg`;
    const segment = clips[i];
    if (!segment?.filename) {
      await runProcess(FFMPEG, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x111111:s=960x540:d=1',
        '-frames:v',
        '1',
        name,
      ], { cwd: workDir });
      names.push(name);
      continue;
    }
    const abs = await resolveProjectVideoById(plan.projectId, segment.filename, plan.config);
    await runProcess(FFMPEG, [
      '-y',
      '-ss',
      String(segment.sourceStart),
      '-i',
      abs,
      '-frames:v',
      '1',
      '-vf',
      `scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2:color=0x111111`,
      name,
    ], { cwd: workDir });
    names.push(name);
  }
  return names;
}

/** 预留：intro 取帧时需要项目路径；调用方通过 plan.projectId 无法拿 Project，改为在 buildPlan 内传 map */
const projectPathCache = new Map<string, Map<string, string>>();

export function registerProjectPaths(projectId: string, map: Map<string, string>): void {
  projectPathCache.set(projectId, map);
}

/** 导出结束后释放路径表，避免长期运行时按项目累积 */
export function clearProjectPaths(projectId: string): void {
  projectPathCache.delete(projectId);
}

async function resolveProjectVideoById(projectId: string, filename: string, _config: EditConfig): Promise<string> {
  const map = projectPathCache.get(projectId);
  const found = map?.get(filename);
  if (!found) throw new EditError('missing_video', `找不到视频路径：${filename}`);
  return found;
}

async function buildIntroVideo(plan: EditPlan): Promise<void> {
  const { config, workDir } = plan;
  if (!config.intro.enabled) return;
  const frames = await extractIntroFrames(plan, workDir);
  const dur = config.intro.duration.toFixed(3);
  const parts: string[] = [];
  const topicFile = config.intro.topic.trim()
    ? await writeTextFile(workDir, 'intro-topic.txt', [config.intro.topic.trim().slice(0, 120)])
    : null;
  for (let i = 0; i < 4; i += 1) {
    const clip = plan.segments.filter((s) => s.kind === 'clip')[i];
    const label = clip?.clipIndex != null ? config.clips[clip.clipIndex]?.model ?? '' : '';
    const labelFile = label
      ? await writeTextFile(workDir, `intro-label-${i}.txt`, [label.slice(0, 40)])
      : null;
    let filter =
      `[${i}:v]scale=960:540:force_original_aspect_ratio=decrease,` +
      `pad=960:540:(ow-iw)/2:(oh-ih)/2:color=0x111111,setsar=1,` +
      `drawbox=x=0:y=0:w=iw:h=ih:color=${ffColor(config.intro.borderColor)}:t=${Math.round(config.intro.borderWidth)}`;
    if (config.intro.showModelNames && labelFile) {
      filter += `,${drawtextOptions(
        {
          ...defaultEditTextStyle(),
          position: 'top-left',
          fontSize: 30,
          backgroundColor: '#000000',
          backgroundOpacity: 45,
          strokeWidth: 0,
          shadow: true,
        },
        labelFile,
      )}`;
    }
    filter += `[q${i}]`;
    parts.push(filter);
  }
  parts.push('[q0][q1]hstack=inputs=2[top]');
  parts.push('[q2][q3]hstack=inputs=2[bottom]');
  parts.push('[top][bottom]vstack=inputs=2[grid]');
  if (config.intro.showTopic && topicFile) {
    parts.push(
      `[grid]${drawtextOptions(
        {
          ...defaultEditTextStyle(),
          position: 'bottom-center',
          fontSize: 44,
          backgroundColor: '#000000',
          backgroundOpacity: 58,
          strokeWidth: 0,
          shadow: true,
        },
        topicFile,
      )}[intro]`,
    );
  } else {
    parts.push('[grid]null[intro]');
  }

  const args = ['-y', '-hide_banner', '-nostdin'];
  for (const frame of frames) args.push('-loop', '1', '-t', dur, '-i', frame);
  args.push('-f', 'lavfi', '-t', dur, '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  args.push(
    '-filter_complex',
    parts.join(';'),
    '-map',
    '[intro]',
    '-map',
    '4:a',
    '-r',
    String(OUTPUT_FPS),
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-shortest',
    '-movflags',
    '+faststart',
    'intro.mp4',
  );
  await runProcess(FFMPEG, args, { cwd: workDir });
}

export async function preparePlan(project: Project, config: EditConfig, workDir: string, outputPath: string): Promise<EditPlan> {
  const items = videoItems(project);
  const allowed = new Set(items.map((it) => it.file.filename));
  const enabled = config.clips.filter((c) => c.enabled && allowed.has(c.filename));
  if (enabled.length === 0) throw new EditError('no_clips', '没有可导出的已启用片段');
  const paths = new Map<string, string>();
  const durations = new Map<string, number>();
  const audios = new Map<string, boolean>();
  for (const clip of enabled) {
    const absolute = await resolveProjectVideo(project, clip.filename);
    const probe = await probeMedia(absolute);
    paths.set(clip.filename, absolute);
    durations.set(clip.filename, probe.duration);
    audios.set(clip.filename, probe.hasAudio);
  }
  registerProjectPaths(project.id, paths);
  const timeline = buildTimeline({ config, durations });
  if (timeline.totalDuration <= 0) throw new EditError('empty_timeline', '时间轴为空');
  const segments: EditSegmentPlan[] = timeline.segments.map((segment) => {
    if (segment.kind === 'intro') {
      return {
        kind: 'intro',
        sourceStart: 0,
        duration: segment.duration,
        hasAudio: true,
        timelineStart: segment.start,
        transition: 'none',
        transitionDuration: 0,
      };
    }
    const clip = config.clips[segment.clipIndex ?? -1];
    const probed = durations.get(segment.filename ?? '') ?? 0;
    const start = Math.max(0, Math.min(clip?.start ?? 0, probed));
    const end = clip && clip.end > start ? Math.min(clip.end, probed) : probed;
    return {
      kind: 'clip',
      clipIndex: segment.clipIndex,
      filename: segment.filename,
      sourceStart: start,
      duration: Math.max(0.02, end - start),
      hasAudio: audios.get(segment.filename ?? '') ?? false,
      timelineStart: segment.start,
      transition: segment.transition,
      transitionDuration: segment.transitionDuration,
    };
  });
  return {
    projectId: project.id,
    segments,
    totalDuration: timeline.totalDuration,
    config,
    workDir,
    outputPath,
  };
}

export async function renderPlan(
  plan: EditPlan,
  opts: { signal?: AbortSignal; onProgress?: (p: ProgressInfo) => void } = {},
): Promise<{ duration: number; size: number }> {
  const { config, workDir } = plan;
  const fontBundle = await copyFonts(workDir);
  if (config.intro.enabled) await buildIntroVideo(plan);

  const textFiles: string[] = [];
  for (let i = 0; i < config.clips.length; i += 1) {
    const clip = config.clips[i];
    const style = resolveClipStyle(config.textStyle, clip);
    const lines = style.visible ? clipTextLines(clip) : [];
    if (lines.length) textFiles[i] = await writeTextFile(workDir, `clip-${i}.txt`, lines);
  }

  // 片头文件作为第一个输入；片段按 plan 顺序（已含 intro 段）
  const args = ['-y', '-hide_banner', '-nostdin'];
  if (config.intro.enabled) args.push('-i', 'intro.mp4');
  plan.segments.forEach((segment) => {
    if (segment.kind === 'intro') return;
    const abs = projectPathCache.get(plan.projectId)?.get(segment.filename ?? '');
    if (!abs) throw new EditError('missing_video', `找不到视频路径：${segment.filename}`);
    args.push('-ss', segment.sourceStart.toFixed(3), '-t', segment.duration.toFixed(3), '-i', abs);
  });

  // buildFinalFilter 的 inputIndex 与「intro 是否存在」一致；intro 段在 segments[0]
  const { filter, totalDuration, videoLabel, audioLabel } = buildFinalFilter(
    plan.segments,
    config,
    textFiles,
    fontBundle.regular,
    fontBundle.bold,
  );
  // 静音导出仍然构建了音频图（用于保证时间轴/转场一致）；用 anullsink 消费掉，
  // 否则 ffmpeg 会因最后一个 acrossfade 输出未连接而直接失败。
  const outputFilter = config.output.mute ? `${filter};[${audioLabel}]anullsink` : filter;
  args.push('-filter_complex', outputFilter, '-map', `[${videoLabel}]`);
  if (!config.output.mute) args.push('-map', `[${audioLabel}]`, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  else args.push('-an');
  args.push(
    '-r',
    String(OUTPUT_FPS),
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    String(Math.max(1, Math.min(8, Number(process.env.OMNI_EDIT_THREADS) || 2))),
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    plan.outputPath,
  );

  await runProcess(FFMPEG, args, {
    cwd: workDir,
    signal: opts.signal,
    totalDuration,
    onProgress: (info) => opts.onProgress?.(info),
  });
  const stat = await fsp.stat(plan.outputPath);
  return { duration: totalDuration, size: stat.size };
}
