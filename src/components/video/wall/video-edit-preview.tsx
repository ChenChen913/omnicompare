'use client';

/**
 * 剪辑成片预览：用 DOM + <video> 近似 FFmpeg 输出。
 * - 单片段阶段只挂载当前片段（转场时最多两个）视频，不为整条时间轴同时解码；
 * - 文字、四宫格片头、进度条均按最终时间轴绘制；
 * - 转场用 CSS 透明度/位移/缩放近似，导出以服务端 FFmpeg 为准。
 */
import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fileUrl } from '@/lib/content-url';
import { EditClip, EditConfig, EditTextStyle } from '@/lib/video-edit/types';
import { clipTextLines, resolveClipStyle } from '@/lib/video-edit/normalize';
import { Timeline, TimelineSegment, segmentAt } from '@/lib/video-edit/timeline';

function hexToRgba(hex: string, opacity: number): string {
  const raw = hex.replace('#', '');
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, opacity))})`;
}

function positionStyle(style: EditTextStyle, scale: number): React.CSSProperties {
  const margin = Math.round(48 * scale);
  switch (style.position) {
    case 'top-left':
      return { left: margin, top: margin };
    case 'top-center':
      return { left: '50%', top: margin, transform: 'translateX(-50%)' };
    case 'top-right':
      return { right: margin, top: margin };
    case 'bottom-center':
      return { left: '50%', bottom: margin, transform: 'translateX(-50%)' };
    case 'bottom-right':
      return { right: margin, bottom: margin };
    case 'bottom-left':
    default:
      return { left: margin, bottom: margin };
  }
}

function TextLayer({ clip, style, scale }: { clip: EditClip; style: EditTextStyle; scale: number }) {
  if (!style.visible) return null;
  const lines = clipTextLines(clip);
  if (lines.length === 0) return null;
  return (
    <div
      className="pointer-events-none absolute max-w-[86%] whitespace-pre-wrap rounded-md px-3 py-2 leading-snug"
      style={{
        ...positionStyle(style, scale),
        color: style.color,
        backgroundColor: hexToRgba(style.backgroundColor, style.backgroundOpacity / 100),
        fontSize: Math.max(8, style.fontSize * scale),
        fontWeight: style.fontWeight === 'bold' ? 700 : 400,
        fontFamily:
          style.fontFamily === 'serif'
            ? 'Georgia, "Songti SC", serif'
            : style.fontFamily === 'mono'
              ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
              : 'ui-sans-serif, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
        textShadow: style.shadow ? `${2 * scale}px ${2 * scale}px ${3 * scale}px rgba(0,0,0,.6)` : undefined,
        WebkitTextStrokeWidth: style.strokeWidth > 0 ? `${style.strokeWidth * scale}px` : undefined,
        WebkitTextStrokeColor: style.strokeWidth > 0 ? style.strokeColor : undefined,
      }}
    >
      {lines.map((line, index) => (
        <div key={index}>{line}</div>
      ))}
    </div>
  );
}

function ClipLayer({
  clip,
  segment,
  timelineTime,
  playing,
  muted,
  volume = 1,
  scale,
  globalStyle,
  layerStyle,
}: {
  clip: EditClip;
  segment: TimelineSegment;
  timelineTime: number;
  playing: boolean;
  muted: boolean;
  volume?: number;
  scale: number;
  globalStyle: EditTextStyle;
  layerStyle?: React.CSSProperties;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const style = resolveClipStyle(globalStyle, clip);
  const sourceTime = Math.max(
    clip.start,
    Math.min(clip.end > clip.start ? clip.end : clip.start + segment.duration, clip.start + (timelineTime - segment.start)),
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, volume));
  }, [volume]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) void video.play().catch(() => {});
    else video.pause();
  }, [playing, segment.filename]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    const desired = Math.max(0, Math.min(video.duration - 0.02, sourceTime));
    if (!playing || Math.abs(video.currentTime - desired) > 0.45) {
      try {
        video.currentTime = desired;
      } catch {
        /* metadata 未就绪 */
      }
    }
  }, [sourceTime, playing]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-black" style={layerStyle}>
      <video
        ref={videoRef}
        src={fileUrl(clip.filename)}
        className="h-full w-full object-contain"
        playsInline
        muted={muted}
        preload="auto"
        onLoadedMetadata={(event) => {
          try {
            event.currentTarget.currentTime = Math.max(0, clip.start);
          } catch {}
        }}
      />
      <TextLayer clip={clip} style={style} scale={scale} />
    </div>
  );
}

function IntroLayer({
  config,
  clips,
  width,
  layerStyle,
}: {
  config: EditConfig;
  clips: EditClip[];
  width: number;
  layerStyle?: React.CSSProperties;
}) {
  const scale = width / 1920;
  const border = Math.max(1, config.intro.borderWidth * scale);
  const cells = Array.from({ length: 4 }, (_, index) => clips[index] ?? null);
  return (
    <div className="absolute inset-0 bg-[#0b0b0b]" style={layerStyle}>
      <div className="grid h-full w-full grid-cols-2 grid-rows-2">
        {cells.map((clip, index) => (
          <div
            key={clip?.filename ?? `empty-${index}`}
            className="relative overflow-hidden bg-[#111]"
            style={{ border: `${border}px solid ${config.intro.borderColor}` }}
          >
            {clip ? (
              <video
                src={fileUrl(clip.filename)}
                className="h-full w-full object-contain"
                muted
                playsInline
                preload="metadata"
                onLoadedMetadata={(event) => {
                  try {
                    event.currentTarget.currentTime = Math.max(0, clip.start);
                  } catch {}
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-white/30">空位</div>
            )}
            {config.intro.showModelNames && clip ? (
              <div
                className="absolute left-0 top-0 max-w-[85%] truncate rounded-br-md bg-black/55 px-3 py-1.5 font-semibold text-white"
                style={{ fontSize: Math.max(10, 30 * scale) }}
              >
                {clip.model}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {config.intro.showTopic && config.intro.topic.trim() ? (
        <div
          className="absolute bottom-8 left-1/2 max-w-[82%] -translate-x-1/2 rounded-md bg-black/60 px-4 py-2 text-center font-semibold text-white"
          style={{ fontSize: Math.max(12, 44 * scale) }}
        >
          {config.intro.topic}
        </div>
      ) : null}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
        <div className="h-full bg-white/70" style={{ width: '100%' }} />
      </div>
      <div className="absolute bottom-4 right-5 rounded bg-black/50 px-2 py-1 text-[10px] text-white/60">片头</div>
      <div className="hidden">{width}</div>
    </div>
  );
}

function ProgressIndicator({ timeline, time }: { timeline: Timeline; time: number }) {
  const clips = timeline.segments.filter((segment) => segment.kind === 'clip');
  if (clips.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-6 bottom-3 flex items-center gap-2">
      {clips.map((segment, index) => {
        const done = time >= segment.end;
        const active = time >= segment.start && time < segment.end;
        const progress = active ? Math.max(0, Math.min(1, (time - segment.start) / segment.duration)) : done ? 1 : 0;
        return (
          <div key={`${segment.filename}-${index}`} className="flex h-1.5 min-w-0 flex-1 items-center">
            {done ? (
              <span className="mx-auto h-1.5 w-1.5 rounded-full bg-white/90" aria-label="已播放" />
            ) : (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/25">
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-75"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function VideoEditPreview({
  config,
  timeline,
  time,
  playing,
  muted,
  className,
}: {
  config: EditConfig;
  timeline: Timeline;
  time: number;
  playing: boolean;
  muted: boolean;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next && next > 0) setWidth(next);
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const scale = width / 1920;
  const current = segmentAt(timeline, time);
  const index = current ? timeline.segments.indexOf(current) : -1;
  const previous = index > 0 ? timeline.segments[index - 1] : null;
  const inTransition =
    current?.kind === 'clip' &&
    current.transition !== 'none' &&
    current.transitionDuration > 0 &&
    time < current.start + current.transitionDuration &&
    previous !== null;
  const transitionProgress = inTransition
    ? Math.max(0, Math.min(1, (time - (current?.start ?? 0)) / Math.max(0.001, current?.transitionDuration ?? 0)))
    : 1;
  const transitionKind = current?.transition ?? 'none';

  const layerFor = (segment: TimelineSegment, isIncoming: boolean): React.CSSProperties => {
    if (!inTransition || !isIncoming) {
      if (!inTransition) return {};
      // 旧片段：淡出 / 左移
      if (transitionKind === 'slide') return { transform: `translateX(${-18 * transitionProgress}%)`, opacity: 1 - transitionProgress };
      return { opacity: 1 - transitionProgress };
    }
    if (transitionKind === 'slide') {
      return { transform: `translateX(${(1 - transitionProgress) * 100}%)`, opacity: 1 };
    }
    if (transitionKind === 'zoom') {
      return { transform: `scale(${0.92 + transitionProgress * 0.08})`, opacity: transitionProgress };
    }
    return { opacity: transitionProgress };
  };

  const renderSegment = (segment: TimelineSegment, incoming: boolean) => {
    const layerStyle = inTransition ? layerFor(segment, incoming) : undefined;
    if (segment.kind === 'intro') {
      return <IntroLayer key="intro" config={config} clips={config.clips.filter((c) => c.enabled)} width={width} layerStyle={layerStyle} />;
    }
    const clip = segment.clipIndex != null ? config.clips[segment.clipIndex] : null;
    if (!clip) return null;
    const volume = !inTransition ? 1 : incoming ? transitionProgress : 1 - transitionProgress;
    return (
      <ClipLayer
        key={`${segment.filename}-${incoming ? 'in' : 'out'}`}
        clip={clip}
        segment={segment}
        timelineTime={time}
        playing={playing && (incoming || inTransition)}
        muted={muted}
        volume={volume}
        scale={scale}
        globalStyle={config.textStyle}
        layerStyle={layerStyle}
      />
    );
  };

  return (
    <div
      ref={hostRef}
      className={cn('relative aspect-video w-full overflow-hidden rounded-2xl border border-border/70 bg-black shadow-sm', className)}
    >
      {timeline.segments.length === 0 ? (
        <div className="flex h-full items-center justify-center gap-2 text-sm text-white/50">
          <Play className="h-4 w-4" aria-hidden />
          暂无可预览片段
        </div>
      ) : (
        <>
          {inTransition && previous ? renderSegment(previous, false) : null}
          {current ? renderSegment(current, true) : null}
          {config.progress.show && current?.kind === 'clip' ? (
            <ProgressIndicator timeline={timeline} time={time} />
          ) : null}
        </>
      )}
    </div>
  );
}
