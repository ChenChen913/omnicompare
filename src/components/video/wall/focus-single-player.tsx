'use client';

/**
 * 专注模式 · 逐个视频全屏播放器。
 *
 * 设计约束：
 * - 播放队列直接由 VideoWall 的 slots 顺序派生，只保留 video 条目；
 * - 始终只挂载一个 <video>，src 直接指向原始文件（/api/files/...），
 *   不经过 canvas、不重编码、不合成；切歌时旧元素卸载，避免多路解码；
 * - 当前视频用稳定文件名追踪，排序/删除后按新队列安全回退；
 * - 自动播放被浏览器拦截时显示可点击的继续入口，不吞掉失败。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Pause, Play, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fileUrl } from '@/lib/content-url';
import { Slot } from '@/lib/types';

type VideoSlot = Slot & { video: NonNullable<Slot['video']> };

function videoKeyOf(slot: VideoSlot): string {
  return slot.video.filename;
}

function ControlButton({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 disabled:cursor-not-allowed disabled:opacity-30',
        active && 'bg-white/15 text-white',
      )}
    >
      {children}
    </button>
  );
}

export function FocusSinglePlayer({
  queue,
  muted,
  playbackRate,
  showTitles,
  wallRef,
}: {
  queue: Slot[];
  muted: boolean;
  playbackRate: number;
  showTitles: boolean;
  wallRef: React.RefObject<HTMLDivElement | null>;
}) {
  const videos = useMemo(
    () => queue.filter((slot): slot is VideoSlot => !!slot.video),
    [queue],
  );
  const videosRef = useRef<VideoSlot[]>(videos);
  useEffect(() => {
    videosRef.current = videos;
  }, [videos]);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  /** 当前视频被删除时回退到最近一次主动选择的位置（夹在有效范围内） */
  const [fallbackIndex, setFallbackIndex] = useState(0);
  const effectiveKey = useMemo(() => {
    if (selectedKey && videos.some((s) => videoKeyOf(s) === selectedKey)) return selectedKey;
    if (videos.length === 0) return null;
    return videoKeyOf(videos[Math.min(fallbackIndex, videos.length - 1)]);
  }, [selectedKey, videos, fallbackIndex]);
  const activeKeyRef = useRef<string | null>(effectiveKey);
  useEffect(() => {
    activeKeyRef.current = effectiveKey;
  }, [effectiveKey]);

  const activeIndexFound = effectiveKey ? videos.findIndex((s) => videoKeyOf(s) === effectiveKey) : -1;
  const activeIndex = activeIndexFound >= 0 ? activeIndexFound : Math.min(fallbackIndex, Math.max(0, videos.length - 1));
  const active = videos[activeIndex] ?? null;
  const currentSrc = active ? fileUrl(active.video.filename) : undefined;

  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [endedKey, setEndedKey] = useState<string | null>(null);
  const [blockedKey, setBlockedKey] = useState<string | null>(null);
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null);
  const [autoPlay, setAutoPlay] = useState(true);

  const playing = effectiveKey !== null && playingKey === effectiveKey;
  const ended = effectiveKey !== null && endedKey === effectiveKey;
  const blocked = effectiveKey !== null && blockedKey === effectiveKey;
  const error = errorState && errorState.key === effectiveKey ? errorState.message : null;
  const buffering = !!effectiveKey && readyKey !== effectiveKey && !blocked && !error;

  /** 下一次挂载视频时是否自动播放：自动连播=true；自动播放关闭时手动切换=false */
  const playOnLoadRef = useRef(true);
  const autoPlayRef = useRef(true);
  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const attemptPlay = useCallback(async () => {
    const video = videoRef.current;
    const key = activeKeyRef.current;
    if (!video || !key) return;
    setBlockedKey(null);
    try {
      await video.play();
    } catch (err) {
      if (video !== videoRef.current || key !== activeKeyRef.current) return;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError') {
        setBlockedKey(key);
      } else if (name !== 'AbortError') {
        setErrorState({ key, message: '视频播放失败，请重试' });
      }
    }
  }, []);

  const goToIndex = useCallback((target: number, play: boolean) => {
    const list = videosRef.current;
    if (list.length === 0) return;
    const next = Math.max(0, Math.min(list.length - 1, target));
    const key = videoKeyOf(list[next]);
    playOnLoadRef.current = play;
    activeKeyRef.current = key;
    setFallbackIndex(next);
    setSelectedKey(key);
  }, []);

  /* 新视频挂载：按 playOnLoad 决定是否自动起播；被浏览器拒绝时进入 blocked 提示 */
  useEffect(() => {
    if (!effectiveKey) return;
    const shouldPlay = playOnLoadRef.current;
    playOnLoadRef.current = true;
    if (!shouldPlay) return;
    const timer = window.setTimeout(() => void attemptPlay(), 50);
    return () => window.clearTimeout(timer);
  }, [effectiveKey, attemptPlay]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    try {
      video.playbackRate = playbackRate;
    } catch {
      /* 个别浏览器对不支持的速率会抛错，忽略 */
    }
  }, [playbackRate, effectiveKey]);

  useEffect(
    () => () => {
      videoRef.current?.pause();
    },
    [],
  );

  const next = useCallback(() => {
    const list = videosRef.current;
    const index = activeKeyRef.current
      ? list.findIndex((s) => videoKeyOf(s) === activeKeyRef.current)
      : -1;
    if (index >= 0 && index < list.length - 1) goToIndex(index + 1, autoPlayRef.current);
  }, [goToIndex]);

  const prev = useCallback(() => {
    const list = videosRef.current;
    const index = activeKeyRef.current
      ? list.findIndex((s) => videoKeyOf(s) === activeKeyRef.current)
      : -1;
    if (index > 0) goToIndex(index - 1, autoPlayRef.current);
  }, [goToIndex]);

  const restart = useCallback(() => {
    const video = videoRef.current;
    const key = activeKeyRef.current;
    if (!video || !key) return;
    try {
      video.currentTime = 0;
    } catch {}
    setEndedKey(null);
    setReadyKey(key);
    void attemptPlay();
  }, [attemptPlay]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.ended) {
      restart();
      return;
    }
    if (video.paused) void attemptPlay();
    else video.pause();
  }, [attemptPlay, restart]);

  const toggleAutoPlay = useCallback(() => {
    const nextAuto = !autoPlayRef.current;
    autoPlayRef.current = nextAuto;
    setAutoPlay(nextAuto);
    /* 在非最后一个视频结束时重新开启自动播放：继续下一段；最后一个保持结束帧，不循环 */
    if (nextAuto && ended) {
      const list = videosRef.current;
      const index = activeKeyRef.current
        ? list.findIndex((s) => videoKeyOf(s) === activeKeyRef.current)
        : -1;
      if (index >= 0 && index < list.length - 1) goToIndex(index + 1, true);
    }
  }, [ended, goToIndex]);

  const handleEnded = useCallback((e: React.SyntheticEvent<HTMLVideoElement>) => {
    if (e.currentTarget !== videoRef.current) return;
    const key = activeKeyRef.current;
    if (!key) return;
    setPlayingKey(null);
    setEndedKey(key);
    if (!autoPlayRef.current) return;
    const list = videosRef.current;
    const index = list.findIndex((s) => videoKeyOf(s) === key);
    if (index >= 0 && index < list.length - 1) goToIndex(index + 1, true);
  }, [goToIndex]);

  const retry = useCallback(() => {
    const key = activeKeyRef.current;
    if (!key) return;
    setErrorState(null);
    setBlockedKey(null);
    setReadyKey(null);
    playOnLoadRef.current = true;
    const video = videoRef.current;
    if (video) {
      try {
        video.load();
      } catch {}
    }
    window.setTimeout(() => void attemptPlay(), 80);
  }, [attemptPlay]);

  /* 逐个模式独立键盘：空格/F 播放暂停、左右切换、R 重播、A 自动播放 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.code === 'Space' || e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        prev();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        restart();
      } else if (e.code === 'KeyA') {
        e.preventDefault();
        toggleAutoPlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, restart, toggleAutoPlay, togglePlay]);

  const isFirst = activeIndex <= 0;
  const isLast = activeIndex >= videos.length - 1;

  return (
    <div
      ref={wallRef}
      data-focus-single
      className="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-2xl bg-black"
    >
      <div className="absolute inset-0 flex items-center justify-center px-2 pb-32 pt-2 sm:px-4 sm:pb-32 sm:pt-4">
        {active && currentSrc ? (
          <video
            key={effectiveKey ?? active.video.filename}
            ref={videoRef}
            src={currentSrc}
            muted={muted}
            playsInline
            preload="auto"
            controls={false}
            onClick={togglePlay}
            onPlay={(e) => {
              if (e.currentTarget !== videoRef.current) return;
              const key = activeKeyRef.current;
              if (!key) return;
              setPlayingKey(key);
              setEndedKey(null);
              setBlockedKey(null);
            }}
            onPause={(e) => {
              if (e.currentTarget !== videoRef.current) return;
              setPlayingKey(null);
            }}
            onWaiting={() => setReadyKey(null)}
            onCanPlay={(e) => {
              if (e.currentTarget === videoRef.current) setReadyKey(activeKeyRef.current);
            }}
            onPlaying={(e) => {
              if (e.currentTarget === videoRef.current) setReadyKey(activeKeyRef.current);
            }}
            onLoadedData={(e) => {
              if (e.currentTarget === videoRef.current) setReadyKey(activeKeyRef.current);
            }}
            onEnded={handleEnded}
            onError={(e) => {
              if (e.currentTarget !== videoRef.current) return;
              const key = activeKeyRef.current;
              if (!key) return;
              setReadyKey(null);
              setErrorState({ key, message: '视频加载失败，文件可能已损坏或格式不受支持' });
            }}
            aria-label={`逐个播放：${active.title || active.video.originalName}`}
            className="h-full w-full cursor-pointer bg-black object-contain"
          />
        ) : (
          <p className="text-sm text-white/60">当前项目没有可播放的视频</p>
        )}
      </div>

      {showTitles && active?.title.trim() && (
        <div
          data-single-title
          className="pointer-events-none absolute left-4 top-4 z-10 max-w-[70%] rounded-lg border border-white/10 bg-black/55 px-3 py-1.5 text-sm font-medium text-white shadow-lg backdrop-blur-sm"
        >
          {active.title}
        </div>
      )}

      {/* 缓冲 */}
      {buffering && !blocked && !error && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-white/70" aria-hidden />
        </div>
      )}

      {/* 自动播放被浏览器拦截：必须给用户一个明确的点击入口 */}
      {blocked && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/60 px-6 text-center">
          <p className="text-sm font-medium text-white/90">浏览器已阻止自动播放</p>
          <p className="max-w-sm text-xs leading-relaxed text-white/55">
            点击下方按钮继续播放当前视频；之后的自动连播会沿用这次授权。
          </p>
          <button
            type="button"
            onClick={() => void attemptPlay()}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <Play className="h-4 w-4 fill-current" aria-hidden />
            点击播放
          </button>
        </div>
      )}

      {/* 加载/播放失败：可重试，也可继续下一个 */}
      {error && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/70 px-6 text-center">
          <p className="text-sm font-medium text-rose-300">视频播放失败</p>
          <p className="max-w-sm text-xs leading-relaxed text-white/55">{error}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={retry}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              重试
            </button>
            {!isLast && (
              <button
                type="button"
                onClick={next}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
              >
                下一个
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 底部播放控制：移动端右侧为悬浮按钮留出空间 */}
      {active && (
        <div className="pointer-events-none absolute bottom-4 left-3 right-20 z-30 flex justify-center sm:left-1/2 sm:right-auto sm:-translate-x-1/2">
          <div className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-white/15 bg-black/70 p-1.5 text-white shadow-xl backdrop-blur-md no-scrollbar">
            <ControlButton label="上一个视频" onClick={prev} disabled={isFirst}>
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </ControlButton>
            <ControlButton
              label={ended ? '重新播放当前视频' : playing ? '暂停' : '播放'}
              onClick={togglePlay}
              active={playing}
            >
              {ended ? (
                <RotateCcw className="h-4 w-4" aria-hidden />
              ) : playing ? (
                <Pause className="h-4 w-4" aria-hidden />
              ) : (
                <Play className="h-4 w-4 fill-current" aria-hidden />
              )}
            </ControlButton>
            <ControlButton label="下一个视频" onClick={next} disabled={isLast}>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </ControlButton>
            <span className="mx-1 h-5 w-px shrink-0 bg-white/15" aria-hidden />
            <span
              data-single-counter
              className="shrink-0 px-1.5 text-[12px] font-semibold tabular-nums text-white/85"
              aria-label={`当前第 ${activeIndex + 1} 个，共 ${videos.length} 个视频`}
            >
              {activeIndex + 1} / {videos.length}
            </span>
            <button
              type="button"
              onClick={toggleAutoPlay}
              aria-pressed={autoPlay}
              aria-label={autoPlay ? '自动播放已开启，点击关闭' : '自动播放已关闭，点击开启'}
              title={autoPlay ? '自动播放已开启' : '自动播放已关闭'}
              className={cn(
                'flex h-9 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50',
                autoPlay ? 'bg-primary/25 text-primary' : 'text-white/55 hover:bg-white/10 hover:text-white/80',
              )}
            >
              <span
                aria-hidden
                className={cn('h-1.5 w-1.5 rounded-full', autoPlay ? 'bg-primary' : 'bg-white/35')}
              />
              自动
            </button>
          </div>
        </div>
      )}

      {ended && (
        <div className="pointer-events-none absolute bottom-20 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/15 bg-black/65 px-3 py-1.5 text-[11px] text-white/70 backdrop-blur">
          {autoPlay && isLast ? '已结束 · 停留在最后一个视频' : '已结束 · 自动播放已关闭'}
        </div>
      )}
    </div>
  );
}
