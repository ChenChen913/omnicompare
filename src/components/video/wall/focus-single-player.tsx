'use client';

/**
 * 专注模式 · 逐个视频全屏播放器。
 *
 * 设计约束：
 * - 播放队列直接由 VideoWall 的 slots 顺序派生，只保留 video 条目；
 * - 视频直连原始文件（/api/files/...），不经过 canvas、不重编码、不合成；
 * - 同屏只保留当前、上一个、下一个三个 <video>，相邻视频提前预载；
 *   非当前视频全部暂停，兼顾“切换不转圈”和“避免多路持续解码”；
 * - 单视频使用与矩阵一致的项目画框比例，所有视频同尺寸；
 *   按黑边填充设置处理画框内留白，模型标识固定在画框左上角（白底黑字）；
 * - 当前视频用稳定文件名追踪，排序/删除后按新队列安全回退；
 * - 自动播放被浏览器拦截时显示可点击的继续入口，不吞掉失败。
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { fileUrl } from '@/lib/content-url';
import { AspectRatio, LetterboxFill, Slot, aspectCss } from '@/lib/types';

type MotionMode = 'slide-x' | 'slide-y' | 'zoom' | 'fade' | 'off';
type MotionItem = { value: MotionMode; label: string; hint: string };

const MOTION_STORAGE_KEY = 'omnicompare.focus.motion';
const MOTION_SPEED_KEY = 'omnicompare.focus.motion-speed';
const MOTION_SPEED_MIN = 0.5;
const MOTION_SPEED_MAX = 2;
const MOTION_SPEED_STEP = 0.25;
/** 默认比旧版更慢一点，用户仍可在底部滑块里继续调慢或调快。 */
const MOTION_SPEED_DEFAULT = 0.75;
const MOTION_ITEMS: MotionItem[] = [
  { value: 'slide-x', label: '横向滑入', hint: '从右侧推入' },
  { value: 'slide-y', label: '纵向滑入', hint: '从下方推入' },
  { value: 'zoom', label: '缩放', hint: '由小放大' },
  { value: 'fade', label: '淡入', hint: '柔和过渡' },
  { value: 'off', label: '关闭动效', hint: '无过渡，立即切换' },
];
const MOTION_LABEL: Record<MotionMode, string> = {
  'slide-x': '滑动',
  'slide-y': '上滑',
  zoom: '缩放',
  fade: '淡入',
  off: '关闭',
};

function savedMotion(): MotionMode {
  if (typeof window === 'undefined') return 'slide-x';
  try {
    const raw = window.localStorage.getItem(MOTION_STORAGE_KEY);
    if (raw === 'slide-x' || raw === 'slide-y' || raw === 'zoom' || raw === 'fade' || raw === 'off') {
      return raw;
    }
  } catch {
    /* 隐私模式禁用 localStorage 时使用默认值 */
  }
  return 'slide-x';
}

function formatMotionSpeed(speed: number): string {
  const text = speed.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${text}×`;
}

function savedMotionSpeed(): number {
  if (typeof window === 'undefined') return MOTION_SPEED_DEFAULT;
  try {
    const raw = Number(window.localStorage.getItem(MOTION_SPEED_KEY));
    if (Number.isFinite(raw) && raw >= MOTION_SPEED_MIN && raw <= MOTION_SPEED_MAX) {
      return raw;
    }
  } catch {
    /* 隐私模式禁用 localStorage 时使用默认值 */
  }
  return MOTION_SPEED_DEFAULT;
}

type VideoSlot = Slot & { video: NonNullable<Slot['video']> };

/**
 * 画框上下必须留出的高度：容器 padding（移动端 20×2 / 桌面 24×2）+ 控制条 54
 * + 控制条与画框间距 12，再留约 76px 余量吸收滚动条、浏览器缩放与取整误差。
 * 取「宁松不紧」：留白多一点不会出纵向滚动条，压得太紧会把控制条挤出视口。
 */
const FOCUS_CHROME_PX = 190;

function videoKeyOf(slot: VideoSlot): string {
  return slot.video.filename;
}

/** 专注逐个的固定画框比例：与矩阵卡片使用同一个项目级比例，保证四个视频同尺寸。 */
function frameRatioOf(aspect: AspectRatio, custom?: { w: number; h: number }): number {
  switch (aspect) {
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    case 'custom':
      return custom && custom.w > 0 && custom.h > 0 ? custom.w / custom.h : 16 / 9;
    default:
      return 16 / 9;
  }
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
  titleFontSize,
  titleWeight,
  aspect,
  customRatio,
  letterboxFill,
  wallRef,
  suspended = false,
}: {
  queue: Slot[];
  muted: boolean;
  playbackRate: number;
  showTitles: boolean;
  titleFontSize: number;
  titleWeight: number;
  aspect: AspectRatio;
  customRatio?: { w: number; h: number };
  letterboxFill: LetterboxFill;
  wallRef: React.RefObject<HTMLDivElement | null>;
  /** 剪辑工作台打开时暂停当前播放器，关闭后保留进度（不自动续播） */
  suspended?: boolean;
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
  /** 所有视频共用一个项目级画框比例，切换时不改变画框尺寸/控制条位置。 */
  const frameRatio = frameRatioOf(aspect, customRatio);
  const frameCss = aspectCss(aspect, customRatio);
  /** 画框高度 = 视口高度 − 上下留白（容器 padding + 控制条 + 间距 + 余量）。
      宽度由「高度 × 画框比例」反推，再受容器宽度约束：大屏上画框会一直长到
      高度吃满为止（历史实现额外加了 1280px 上限，导致 2K/4K 屏只能用到三分之一宽度）。 */
  const stageWidth = `min(100%, calc(max(160px, 100dvh - ${FOCUS_CHROME_PX}px) * ${frameRatio.toFixed(6)}))`;

  /** 当前视频原始像素尺寸：只用于把真实画面按原始比例居中放进固定画框。 */
  const [naturalSizes, setNaturalSizes] = useState<Record<string, { width: number; height: number }>>({});
  const activeNatural = effectiveKey ? naturalSizes[effectiveKey] : undefined;
  const contentRatio = activeNatural ? activeNatural.width / activeNatural.height : frameRatio;
  const contentStyle: React.CSSProperties =
    letterboxFill === 'cover'
      ? { width: '100%', height: '100%' }
      : contentRatio >= frameRatio
        ? { width: '100%', aspectRatio: contentRatio }
        : { height: '100%', aspectRatio: contentRatio };

  const rememberNaturalSize = useCallback((key: string, el: HTMLVideoElement) => {
    if (!el.videoWidth || !el.videoHeight) return;
    setNaturalSizes((prev) => {
      const cur = prev[key];
      if (cur?.width === el.videoWidth && cur?.height === el.videoHeight) return prev;
      return { ...prev, [key]: { width: el.videoWidth, height: el.videoHeight } };
    });
  }, []);

  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [endedKey, setEndedKey] = useState<string | null>(null);
  const [blockedKey, setBlockedKey] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null);
  const [autoPlay, setAutoPlay] = useState(true);

  /** 切换动效：横向/纵向滑入、缩放、淡入、关闭；选择写入 localStorage。 */
  const [motion, setMotion] = useState<MotionMode>(savedMotion);
  const motionRef = useRef<MotionMode>(motion);
  const motionElRef = useRef<HTMLDivElement | null>(null);
  const slideDirectionRef = useRef(1);
  const previousMotionKeyRef = useRef<string | null>(null);

  /** 动效速度：0.5× 最慢、2× 最快；默认 0.75×。 */
  const [motionSpeed, setMotionSpeed] = useState<number>(savedMotionSpeed);
  const motionSpeedRef = useRef<number>(motionSpeed);

  useEffect(() => {
    motionRef.current = motion;
    try {
      window.localStorage.setItem(MOTION_STORAGE_KEY, motion);
    } catch {
      /* 忽略存储失败 */
    }
  }, [motion]);

  useEffect(() => {
    motionSpeedRef.current = motionSpeed;
    try {
      window.localStorage.setItem(MOTION_SPEED_KEY, String(motionSpeed));
    } catch {
      /* 忽略存储失败 */
    }
  }, [motionSpeed]);

  /** 切换后让新画面执行一次进场动画；动画只作用于内层，不影响固定画框定位。 */
  useEffect(() => {
    if (!effectiveKey) return;
    const previous = previousMotionKeyRef.current;
    previousMotionKeyRef.current = effectiveKey;
    if (!previous || previous === effectiveKey) return;
    const mode = motionRef.current;
    if (mode === 'off') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const el = motionElRef.current;
    if (!el) return;
    const direction = slideDirectionRef.current >= 0 ? 1 : -1;
    let keyframes: Keyframe[];
    let duration: number;
    switch (mode) {
      case 'slide-y':
        keyframes = [
          { opacity: 1, transform: 'translateY(100%)' },
          { opacity: 1, transform: 'translateY(0)' },
        ];
        duration = 440;
        break;
      case 'zoom':
        keyframes = [
          { opacity: 0.2, transform: 'scale(0.72)' },
          { opacity: 1, transform: 'scale(1)' },
        ];
        duration = 420;
        break;
      case 'fade':
        keyframes = [{ opacity: 0 }, { opacity: 1 }];
        duration = 320;
        break;
      default:
        keyframes = [
          { opacity: 1, transform: `translateX(${direction * 100}%)` },
          { opacity: 1, transform: 'translateX(0)' },
        ];
        duration = 460;
        break;
    }
    const speed = motionSpeedRef.current;
    const animation = el.animate(keyframes, {
      duration: Math.round(duration / speed),
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    });
    return () => animation.cancel();
  }, [effectiveKey]);

  const playing = effectiveKey !== null && playingKey === effectiveKey;
  const ended = effectiveKey !== null && endedKey === effectiveKey;
  const blocked = effectiveKey !== null && blockedKey === effectiveKey;
  const error = errorState && errorState.key === effectiveKey ? errorState.message : null;

  /** 下一次切换是否自动播放：首次进入逐个模式保持暂停，等用户点播放/按空格；
      之后按“自动”开关决定手动切换/自动连播是否起播。 */
  const playOnLoadRef = useRef(false);
  const autoPlayRef = useRef(true);
  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);

  /** 当前、上一个、下一个三个视频元素：相邻视频提前预载，切换时无需等待新元素加载。 */
  const videoElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());

  /** 模糊填充背景层：当前 + 相邻各一个同源镜像，预载后只让当前层显示并同步播放，
      切换时目标画框的模糊背景已经就绪，不会先闪黑边。 */
  const bgVideoElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const syncBackground = useCallback(() => {
    const key = activeKeyRef.current;
    const main = key ? videoElsRef.current.get(key) : null;
    for (const [bgKey, bg] of bgVideoElsRef.current) {
      if (bgKey !== key) bg.pause();
    }
    const bg = key ? bgVideoElsRef.current.get(key) : null;
    if (!main || !bg) return;
    try {
      bg.playbackRate = main.playbackRate;
      if (Math.abs(bg.currentTime - main.currentTime) > 0.35) {
        bg.currentTime = main.currentTime;
      }
      if (main.paused) {
        bg.pause();
      } else {
        void bg.play().catch(() => {});
      }
    } catch {
      /* 元数据未就绪时设置 currentTime 会抛错，忽略 */
    }
  }, []);

  const attemptPlay = useCallback(async () => {
    const key = activeKeyRef.current;
    const video = key ? videoElsRef.current.get(key) : null;
    if (!video || !key) return;
    setBlockedKey(null);
    try {
      await video.play();
    } catch (err) {
      if (key !== activeKeyRef.current) return;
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
    const currentIndex = activeKeyRef.current
      ? list.findIndex((s) => videoKeyOf(s) === activeKeyRef.current)
      : -1;
    slideDirectionRef.current = next >= currentIndex ? 1 : -1;
    const key = videoKeyOf(list[next]);
    playOnLoadRef.current = play;
    activeKeyRef.current = key;
    setFallbackIndex(next);
    setSelectedKey(key);
    setPlayingKey(null);
    setEndedKey(null);
    setBlockedKey(null);
    setErrorState(null);
  }, []);

  /* 切换当前视频：暂停其他所有视频；重置目标到开头；按 playOnLoad 起播。
     play() 失败时由 blocked/error 分支给出可操作提示，不展示转圈加载。
     起播放到 setTimeout 中，避免在 effect 内同步 setState。 */
  useEffect(() => {
    if (!effectiveKey) return;
    for (const [key, el] of videoElsRef.current) {
      if (key !== effectiveKey && !el.paused) el.pause();
    }
    const video = videoElsRef.current.get(effectiveKey);
    if (!video) return;
    try {
      if (video.currentTime > 0.01) video.currentTime = 0;
    } catch {
      /* 元数据未就绪时个别浏览器会抛错，等 canplay 后仍可播放 */
    }
    syncBackground();
    if (!playOnLoadRef.current) return;
    const timer = window.setTimeout(() => {
      playOnLoadRef.current = false;
      void attemptPlay();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [effectiveKey, attemptPlay, syncBackground]);

  /* 倍速只改播放速率，不重置进度（否则切换倍速会把视频打回开头）。 */
  useEffect(() => {
    const video = effectiveKey ? videoElsRef.current.get(effectiveKey) : null;
    if (!video) return;
    try {
      video.playbackRate = playbackRate;
    } catch {
      /* 个别浏览器对不支持的速率会抛错，忽略 */
    }
    syncBackground();
  }, [playbackRate, effectiveKey, syncBackground]);

  useEffect(
    () => () => {
      for (const el of videoElsRef.current.values()) el.pause();
      videoElsRef.current.clear();
      for (const bg of bgVideoElsRef.current.values()) bg.pause();
      bgVideoElsRef.current.clear();
    },
    [],
  );

  /** 剪辑工作台叠在上层时暂停底层播放器，避免双份音频/解码；关闭后恢复原先的播放/暂停状态。 */
  const wasSuspendedRef = useRef(false);
  const resumeAfterSuspendRef = useRef(false);
  useEffect(() => {
    if (suspended) {
      if (!wasSuspendedRef.current) {
        wasSuspendedRef.current = true;
        const active = effectiveKey ? videoElsRef.current.get(effectiveKey) : null;
        resumeAfterSuspendRef.current = Boolean(active && !active.paused) || playingKey === effectiveKey;
      }
      for (const el of videoElsRef.current.values()) el.pause();
      for (const bg of bgVideoElsRef.current.values()) bg.pause();
      const timer = window.setTimeout(() => setPlayingKey(null), 0);
      return () => window.clearTimeout(timer);
    }
    if (!wasSuspendedRef.current) return;
    wasSuspendedRef.current = false;
    if (!resumeAfterSuspendRef.current) return;
    resumeAfterSuspendRef.current = false;
    const key = activeKeyRef.current;
    const active = key ? videoElsRef.current.get(key) : null;
    if (active) void active.play().catch(() => {});
  }, [suspended, effectiveKey, playingKey]);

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
    const key = activeKeyRef.current;
    const video = key ? videoElsRef.current.get(key) : null;
    if (!video || !key) return;
    try {
      video.currentTime = 0;
    } catch {}
    setEndedKey(null);
    void attemptPlay();
  }, [attemptPlay]);

  const togglePlay = useCallback(() => {
    const key = activeKeyRef.current;
    const video = key ? videoElsRef.current.get(key) : null;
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

  const handleEnded = useCallback((key: string) => {
    if (key !== activeKeyRef.current) return;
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
    const video = videoElsRef.current.get(key);
    setErrorState(null);
    setBlockedKey(null);
    playOnLoadRef.current = true;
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

  /** 预载窗口：当前 + 相邻各一个；最多三个元素，顺序切换无需新建视频节点。 */
  const poolIndices = useMemo(() => {
    if (videos.length === 0) return [];
    const set = new Set<number>([activeIndex]);
    if (activeIndex > 0) set.add(activeIndex - 1);
    if (activeIndex < videos.length - 1) set.add(activeIndex + 1);
    return [...set].sort((a, b) => a - b);
  }, [activeIndex, videos.length]);

  /** 逐个模式临时隐藏常驻滚动条与 scrollbar-gutter，退出时精确还原，
      避免右侧 15px 滚动条槽在录制画面里留一条竖边。 */
  useEffect(() => {
    const html = document.documentElement;
    const prevOverflowY = html.style.overflowY;
    const prevGutter = html.style.scrollbarGutter;
    html.style.overflowY = 'hidden';
    html.style.scrollbarGutter = 'auto';
    return () => {
      html.style.overflowY = prevOverflowY;
      html.style.scrollbarGutter = prevGutter;
    };
  }, []);

  const isFirst = activeIndex <= 0;
  const isLast = activeIndex >= videos.length - 1;
  const titleText = active
    ? (active.title.trim() || active.eval?.model?.trim() || active.video.originalName)
    : '';

  return (
    <div
      ref={wallRef}
      data-focus-single
      data-single-fit="fit"
      className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-background"
    >
      {/* 逐个播放器：画框尺寸固定，控制条固定在其下方；模型标识叠在画框左上角。 */}
      <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-5 sm:px-8 sm:py-6">
        <div
          className="flex w-full flex-col items-center"
          style={{ width: stageWidth }}
        >
          {/* 固定项目级画框：四个视频共用，不随单个视频原始比例变化。 */}
          <div
            data-single-stage
            data-single-fill={letterboxFill}
            data-single-motion={motion}
            data-single-motion-speed={motionSpeed}
            className="relative w-full overflow-hidden bg-black"
            style={{ aspectRatio: frameCss }}
          >
            {/* 模糊填充：当前 + 相邻各一个同源镜像层，全部预载，仅当前层可见 */}
            {letterboxFill === 'blur' && active && poolIndices.map((index) => {
              const item = videos[index];
              const key = videoKeyOf(item);
              const isActive = key === effectiveKey;
              return (
                <video
                  key={`bg-${key}`}
                  ref={(el) => {
                    if (el) bgVideoElsRef.current.set(key, el);
                    else bgVideoElsRef.current.delete(key);
                  }}
                  data-single-bg
                  data-active={isActive ? 'true' : 'false'}
                  src={fileUrl(item.video.filename)}
                  aria-hidden
                  tabIndex={-1}
                  muted
                  loop
                  playsInline
                  preload="auto"
                  onLoadedMetadata={() => {
                    if (isActive) syncBackground();
                  }}
                  className={cn(
                    'pointer-events-none absolute inset-0 z-0 h-full w-full scale-110 object-cover blur-2xl',
                    isActive ? 'opacity-100' : 'opacity-0',
                  )}
                />
              );
            })}

            {/* 模型标识固定在画框左上角（含黑边/模糊填充区），不随源视频比例浮动 */}
            {showTitles && titleText && (
              <div
                data-single-header
                className="pointer-events-none absolute left-3 top-3 z-30 flex max-w-[calc(100%_-_1.5rem)] items-center gap-2 rounded-full border border-black/10 bg-white px-3 py-1.5 shadow-lg"
              >
                {active?.icon && (
                  <img
                    key={active.icon.filename}
                    src={fileUrl(active.icon.filename)}
                    alt=""
                    className="h-8 w-auto max-w-[100px] shrink-0 object-contain"
                    onLoad={(e) => {
                      e.currentTarget.style.display = '';
                    }}
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <span
                  data-single-title
                  style={{
                    fontSize: `${Math.min(48, Math.max(16, titleFontSize))}px`,
                    fontWeight: titleWeight,
                    color: '#000000',
                  }}
                  className="min-w-0 truncate leading-tight"
                >
                  {titleText}
                </span>
              </div>
            )}

            {active ? (
              <div
                data-single-content
                className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 overflow-hidden"
                style={contentStyle}
              >
                <div ref={motionElRef} data-single-content-anim className="absolute inset-0">
                  {poolIndices.map((index) => {
                  const item = videos[index];
                  const key = videoKeyOf(item);
                  const isActive = key === effectiveKey;
                  return (
                    <video
                      key={key}
                      data-focus-single-video
                      data-active={isActive ? 'true' : 'false'}
                      ref={(el) => {
                        if (el) videoElsRef.current.set(key, el);
                        else videoElsRef.current.delete(key);
                      }}
                      src={fileUrl(item.video.filename)}
                      muted={isActive ? muted : true}
                      playsInline
                      preload="auto"
                      controls={false}
                      tabIndex={isActive ? 0 : -1}
                      aria-hidden={!isActive}
                      aria-label={`逐个播放：${item.title || item.video.originalName}`}
                      onClick={isActive ? togglePlay : undefined}
                      onLoadedMetadata={(e) => {
                        rememberNaturalSize(key, e.currentTarget);
                        if (isActive) syncBackground();
                      }}
                      onPlay={(e) => {
                        if (key !== activeKeyRef.current) {
                          e.currentTarget.pause();
                          return;
                        }
                        setPlayingKey(key);
                        setEndedKey(null);
                        setBlockedKey(null);
                        syncBackground();
                      }}
                      onPause={() => {
                        if (key === activeKeyRef.current) {
                          setPlayingKey(null);
                          syncBackground();
                        }
                      }}
                      onSeeked={() => {
                        if (isActive) syncBackground();
                      }}
                      onRateChange={() => {
                        if (isActive) syncBackground();
                      }}
                      onEnded={() => {
                        for (const bg of bgVideoElsRef.current.values()) bg.pause();
                        handleEnded(key);
                      }}
                      onError={() => {
                        setErrorState({ key, message: '视频加载失败，文件可能已损坏或格式不受支持' });
                      }}
                      className={cn(
                        'absolute inset-0 z-10 h-full w-full',
                        letterboxFill === 'cover' ? 'object-cover' : 'object-contain',
                        isActive ? 'cursor-pointer opacity-100' : 'pointer-events-none opacity-0',
                      )}
                    />
                  );
                })}
                </div>
              </div>
            ) : (
              <p className="absolute inset-0 flex items-center justify-center text-sm text-white/60">
                当前项目没有可播放的视频
              </p>
            )}

            {ended && (
              <span className="pointer-events-none absolute bottom-3 left-3 z-20 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-[11px] text-white/75 shadow backdrop-blur">
                {autoPlay && isLast ? '已结束 · 停留在最后一个视频' : '已结束 · 自动播放已关闭'}
              </span>
            )}

            {/* 自动播放被浏览器拦截：必须给用户一个明确的点击入口 */}
            {blocked && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-black/60 px-6 py-4 text-center">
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
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-black/70 px-6 py-4 text-center">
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
          </div>
          {/* 播放控制：占固定高度，始终紧贴画框下方，切换视频时不跳动 */}
          <div
            data-single-controls-wrap
            className="mt-3 flex h-[54px] w-full shrink-0 items-center justify-center"
          >
            {active && (
              <div
                data-single-controls
                className="pointer-events-auto flex max-w-[calc(100vw-1rem)] shrink-0 items-center gap-0.5 overflow-x-auto rounded-full border border-white/15 bg-black/70 p-1.5 text-white shadow-xl backdrop-blur-md no-scrollbar"
              >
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
                <span className="mx-1 h-5 w-px shrink-0 bg-white/15" aria-hidden />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-single-motion-toggle
                      aria-label={`切换动效：当前${MOTION_LABEL[motion]}`}
                      title={`切换动效：当前${MOTION_LABEL[motion]}`}
                      className="flex h-9 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden />
                      {MOTION_LABEL[motion]}
                      <ChevronDown className="h-3 w-3 opacity-60" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    data-single-motion-menu
                    side="top"
                    align="center"
                    sideOffset={10}
                    collisionPadding={12}
                    className="w-52 rounded-xl border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
                  >
                    <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                      切换动效
                    </DropdownMenuLabel>
                    {MOTION_ITEMS.map((item) => (
                      <Fragment key={item.value}>
                        {item.value === 'off' && (
                          <DropdownMenuSeparator className="my-1 bg-border/70" />
                        )}
                        <DropdownMenuItem
                          data-single-motion-option={item.value}
                          onSelect={() => setMotion(item.value)}
                          className={cn(
                            'gap-2 rounded-lg px-2 py-2 text-[12px]',
                            motion === item.value && 'bg-accent text-accent-foreground',
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              motion === item.value ? 'bg-primary' : 'bg-muted-foreground/40',
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold">{item.label}</span>
                            <span className="block text-[10px] text-muted-foreground">{item.hint}</span>
                          </span>
                          {motion === item.value && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                        </DropdownMenuItem>
                      </Fragment>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      data-single-motion-speed-toggle
                      aria-label={`动效速度：当前${formatMotionSpeed(motionSpeed)}`}
                      title={`动效速度：当前${formatMotionSpeed(motionSpeed)}`}
                      className="flex h-9 shrink-0 items-center gap-0.5 rounded-full px-1 text-[10px] font-semibold tabular-nums text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                    >
                      <Gauge className="h-3.5 w-3.5" aria-hidden />
                      <span className="tabular-nums max-[380px]:hidden">{formatMotionSpeed(motionSpeed)}</span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    data-single-motion-speed-panel
                    side="top"
                    align="center"
                    sideOffset={10}
                    collisionPadding={12}
                    className="w-56 rounded-xl border-border bg-popover p-3 text-popover-foreground shadow-xl"
                  >
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span>动效速度</span>
                      <span className="tabular-nums text-primary">{formatMotionSpeed(motionSpeed)}</span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">滑块越靠右，切换越快</p>
                    <input
                      type="range"
                      min={MOTION_SPEED_MIN}
                      max={MOTION_SPEED_MAX}
                      step={MOTION_SPEED_STEP}
                      value={motionSpeed}
                      onChange={(event) => setMotionSpeed(Number(event.target.value))}
                      data-single-motion-speed
                      aria-label="动效速度"
                      className="mt-3 h-1.5 w-full cursor-pointer accent-primary"
                    />
                    <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>慢 0.5×</span>
                      <span>2× 快</span>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
