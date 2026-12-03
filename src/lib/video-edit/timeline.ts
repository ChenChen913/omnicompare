/**
 * 剪辑时间轴的纯计算：片段时长、转场重叠、全片总时长与「当前片段」定位。
 * 预览与服务端导出共用同一套公式，避免 UI 算出来的总时长和成片对不上。
 */
import { EditClip, EditConfig } from './types';

export interface TimelineSegment {
  kind: 'intro' | 'clip';
  /** clip 段才有 */
  clipIndex?: number;
  filename?: string;
  /** 片段自身有效时长（秒） */
  duration: number;
  /** 进入本段的转场；intro / 无片头时的第一段为 none */
  transition: EditConfig['clips'][number]['transition'];
  transitionDuration: number;
  /** 在最终时间轴上的起止（含转场重叠） */
  start: number;
  end: number;
}

export interface Timeline {
  segments: TimelineSegment[];
  totalDuration: number;
}

export interface TimelineInput {
  config: Pick<EditConfig, 'clips' | 'intro'>;
  /** 服务端 ffprobe 或浏览器 metadata 得到的原始视频时长 */
  durations: Map<string, number>;
}

function clipDuration(clip: EditClip, probed: number): number {
  if (!(probed > 0)) return 0;
  const start = Math.max(0, Math.min(clip.start, probed));
  const end = clip.end > start ? Math.min(clip.end, probed) : probed;
  return Math.max(0, end - start);
}

/**
 * 转场时长不能超过相邻两段中较短者的一半，否则 xfade 的 offset 会落到片段外。
 * 返回实际采用的转场时长。
 */
export function fitTransition(duration: number, prevDuration: number, nextDuration: number): number {
  if (!(duration > 0) || !(prevDuration > 0) || !(nextDuration > 0)) return 0;
  return Math.min(duration, prevDuration / 2, nextDuration / 2);
}

export function buildTimeline({ config, durations }: TimelineInput): Timeline {
  const segments: TimelineSegment[] = [];
  const enabled = config.clips
    .map((clip, index) => ({ clip, index }))
    .filter(({ clip }) => clip.enabled);
  const introDuration = config.intro.enabled && enabled.length > 0 ? config.intro.duration : 0;

  if (introDuration > 0) {
    segments.push({
      kind: 'intro',
      duration: introDuration,
      transition: 'none',
      transitionDuration: 0,
      start: 0,
      end: introDuration,
    });
  }

  let cursor = introDuration;
  let previous: TimelineSegment | null = segments[0] ?? null;
  enabled.forEach(({ clip, index }) => {
    const duration = clipDuration(clip, durations.get(clip.filename) ?? 0);
    if (!(duration > 0)) return;
    // 没有片头时第一段不做转场（从黑场淡入没有意义，也会让总时长公式多减一次）
    const wantsTransition = previous !== null && clip.transition !== 'none';
    const td = wantsTransition
      ? fitTransition(clip.transitionDuration, previous?.duration ?? 0, duration)
      : 0;
    const start = Math.max(0, cursor - td);
    const segment: TimelineSegment = {
      kind: 'clip',
      clipIndex: index,
      filename: clip.filename,
      duration,
      transition: wantsTransition ? clip.transition : 'none',
      transitionDuration: td,
      start,
      end: start + duration,
    };
    segments.push(segment);
    previous = segment;
    cursor = segment.end;
  });

  const totalDuration = segments.length > 0 ? segments[segments.length - 1].end : 0;
  return { segments, totalDuration };
}

/** 当前时间落在哪一段；转场重叠区归入后一段（与 xfade 的视觉主导一致） */
export function segmentAt(timeline: Timeline, time: number): TimelineSegment | null {
  if (timeline.segments.length === 0) return null;
  const t = Math.max(0, Math.min(time, Math.max(0, timeline.totalDuration - 0.001)));
  let found: TimelineSegment | null = null;
  for (const segment of timeline.segments) {
    if (t >= segment.start && t < segment.end) found = segment;
  }
  return found ?? timeline.segments[timeline.segments.length - 1];
}

/** 段内进度 0-1（按最终时间轴，而不是预览视频的 currentTime） */
export function segmentProgress(segment: TimelineSegment, time: number): number {
  if (!(segment.duration > 0)) return 0;
  return Math.max(0, Math.min(1, (time - segment.start) / segment.duration));
}
