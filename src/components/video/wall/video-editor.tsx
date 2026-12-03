'use client';

/**
 * 视频剪辑工作台（专注模式入口）。
 *
 * 布局：左侧成片预览 + 简化时间轴，右侧片段/片头/文字/导出设置。
 * 数据：GET/PATCH /api/projects/[id]/edit 持久化；导出走服务端 FFmpeg 任务。
 * 原则：只引用项目已有视频文件，不复制素材；预览按需挂载当前片段，避免全量解码。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { fileUrl } from '@/lib/content-url';
import {
  EditClip,
  EditConfig,
  EditFontFamily,
  EditTextPosition,
  EditTextStyle,
  EditTransition,
  defaultClipText,
} from '@/lib/video-edit/types';
import { buildTimeline, segmentAt } from '@/lib/video-edit/timeline';
import { VideoEditPreview } from './video-edit-preview';

interface EditVideoMeta {
  filename: string;
  title: string;
  model: string;
  modelVersion: string;
  costUSD: number | null;
  durationMs: number | null;
  rating: number | null;
  notes: string;
  prompt: string;
  originalName: string;
  size: number;
}

interface ExportJobInfo {
  id: string;
  status: 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';
  progress: number;
  size?: number;
  duration?: number;
  width?: number;
  height?: number;
  error?: string;
  downloadName?: string;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const TRANSITIONS: Array<{ value: EditTransition; label: string }> = [
  { value: 'none', label: '无转场（直接切换）' },
  { value: 'fade', label: '淡入淡出' },
  { value: 'zoom', label: '缩放' },
  { value: 'slide', label: '滑动' },
];
const POSITIONS: Array<{ value: EditTextPosition; label: string }> = [
  { value: 'bottom-left', label: '左下' },
  { value: 'bottom-center', label: '底部居中' },
  { value: 'bottom-right', label: '右下' },
  { value: 'top-left', label: '左上' },
  { value: 'top-center', label: '顶部居中' },
  { value: 'top-right', label: '右上' },
];
const FONTS: Array<{ value: EditFontFamily; label: string }> = [
  { value: 'sans', label: '无衬线' },
  { value: 'serif', label: '衬线' },
  { value: 'mono', label: '等宽' },
];

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function clipFromMeta(meta: EditVideoMeta, index: number, transition: EditTransition, duration: number): EditClip {
  return {
    filename: meta.filename,
    model: meta.model || meta.title || `模型 ${index + 1}`,
    modelVersion: meta.modelVersion,
    costUSD: meta.costUSD,
    durationMs: meta.durationMs,
    rating: meta.rating,
    notes: meta.notes,
    prompt: meta.prompt,
    start: 0,
    end: 0,
    enabled: true,
    transition: index === 0 ? 'none' : transition,
    transitionDuration: duration,
    text: defaultClipText(),
  };
}

function loadVideoDuration(filename: string): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let done = false;
    const finish = (value: number | null) => {
      if (done) return;
      done = true;
      video.removeAttribute('src');
      video.load();
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 8000);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null);
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    video.src = fileUrl(filename);
  });
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
        <span>{label}</span>
        {hint ? <span className="font-normal text-muted-foreground/70">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

const inputClass =
  'h-8 w-full rounded-lg border border-border/70 bg-background px-2.5 text-xs text-foreground outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/15';

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-left text-xs text-foreground/90 transition-colors hover:bg-muted/40"
      aria-pressed={checked}
    >
      <span>{label}</span>
      <span
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-muted-foreground/25',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
            checked ? 'translate-x-[18px]' : 'translate-x-0.5',
          )}
        />
      </span>
    </button>
  );
}

function Section({
  title,
  icon,
  children,
  defaultOpen = true,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="group rounded-xl border border-border/70 bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-foreground/90 marker:hidden">
        <span className="flex items-center gap-2">
          {icon}
          {title}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 border-t border-border/60 px-3 py-3">{children}</div>
    </details>
  );
}

export function VideoEditor({
  open,
  onClose,
  projectId,
  projectName,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
}) {
  const [config, setConfig] = useState<EditConfig | null>(null);
  const [videos, setVideos] = useState<EditVideoMeta[]>([]);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [job, setJob] = useState<ExportJobInfo | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const configRef = useRef<EditConfig | null>(null);
  const dirtyRef = useRef(false);
  const savePromiseRef = useRef<Promise<void> | null>(null);
  const timeRef = useRef(0);

  useEffect(() => {
    configRef.current = config;
  }, [config]);
  useEffect(() => {
    timeRef.current = time;
  }, [time]);

  /* 打开时加载配置/视频/最近任务 */
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    setJob(null);
    setExportError(null);
    setPlaying(false);
    setTime(0);
    (async () => {
      try {
        const [editRes, jobsRes] = await Promise.all([
          fetch(`/api/projects/${encodeURIComponent(projectId)}/edit`, { cache: 'no-store', signal: controller.signal }),
          fetch(`/api/projects/${encodeURIComponent(projectId)}/edit/export`, { cache: 'no-store', signal: controller.signal }),
        ]);
        const editData = (await editRes.json().catch(() => null)) as
          | { config: EditConfig; videos: EditVideoMeta[]; durations?: Record<string, number>; missing?: string[]; error?: string }
          | null;
        if (!editRes.ok || !editData?.config) throw new Error(editData?.error || '读取剪辑配置失败');
        if (controller.signal.aborted) return;
        setConfig(editData.config);
        configRef.current = editData.config;
        dirtyRef.current = false;
        setVideos(editData.videos ?? []);
        setDurations(editData.durations ?? {});
        setMissing(editData.missing ?? []);
        setSelectedFilename(editData.config.clips[0]?.filename ?? null);
        setSaveState('idle');
        const jobsData = (await jobsRes.json().catch(() => null)) as { jobs?: ExportJobInfo[] } | null;
        const latest = jobsData?.jobs?.[0] ?? null;
        if (latest) setJob(latest);
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : '读取剪辑配置失败');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [open, projectId]);

  /* 服务端拿不到时长（如 ffmpeg 未装）时，用浏览器 metadata 兜底 */
  useEffect(() => {
    if (!open || videos.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const video of videos) {
        if (cancelled) return;
        if (durations[video.filename]) continue;
        const value = await loadVideoDuration(video.filename);
        if (cancelled || !value) continue;
        setDurations((prev) => (prev[video.filename] ? prev : { ...prev, [video.filename]: value }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, videos, durations]);

  const durationMap = useMemo(() => new Map(Object.entries(durations)), [durations]);
  const timeline = useMemo(
    () => (config ? buildTimeline({ config, durations: durationMap }) : { segments: [], totalDuration: 0 }),
    [config, durationMap],
  );
  const total = timeline.totalDuration;
  const selectedIndex = config?.clips.findIndex((clip) => clip.filename === selectedFilename) ?? -1;
  const selected = selectedIndex >= 0 ? config?.clips[selectedIndex] ?? null : null;

  useEffect(() => {
    if (time > total) {
      setTime(total);
      timeRef.current = total;
    }
  }, [total, time]);

  /* 播放时钟：跟随最终时间轴，而不是当前 <video> 的 currentTime */
  useEffect(() => {
    if (!playing || total <= 0) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = (now - last) / 1000;
      last = now;
      const next = Math.min(total, timeRef.current + delta);
      timeRef.current = next;
      setTime(next);
      if (next >= total - 0.001) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, total]);

  const seek = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(total, next));
    timeRef.current = clamped;
    setTime(clamped);
  }, [total]);

  const seekSegment = useCallback(
    (segment: { start: number; duration: number }, fraction = 0) => {
      seek(segment.start + segment.duration * fraction);
    },
    [seek],
  );

  const saveNow = useCallback(async () => {
    if (!configRef.current) return;
    while (dirtyRef.current) {
      if (savePromiseRef.current) {
        await savePromiseRef.current;
      }
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      setSaveState('saving');
      const snapshot = configRef.current;
      let ok = true;
      const promise = (async () => {
        try {
          const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/edit`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ config: snapshot }),
          });
          const data = (await res.json().catch(() => null)) as { config?: EditConfig; error?: string } | null;
          if (!res.ok || !data?.config) throw new Error(data?.error || '保存失败');
          setSaveState('saved');
          window.setTimeout(() => setSaveState((cur) => (cur === 'saved' ? 'idle' : cur)), 1800);
        } catch (err) {
          ok = false;
          dirtyRef.current = true;
          setSaveState('error');
          toast.error(err instanceof Error ? err.message : '剪辑配置保存失败', { id: 'edit-save' });
        } finally {
          savePromiseRef.current = null;
        }
      })();
      savePromiseRef.current = promise;
      await promise;
      if (!ok) break;
      if (dirtyRef.current) continue;
      break;
    }
  }, [projectId]);

  /* 配置变化自动保存（首次加载不保存） */
  const firstConfigRef = useRef(true);
  useEffect(() => {
    if (!open) {
      firstConfigRef.current = true;
      return;
    }
    if (!config) return;
    if (firstConfigRef.current) {
      firstConfigRef.current = false;
      return;
    }
    dirtyRef.current = true;
    setSaveState('saving');
    const timer = window.setTimeout(() => void saveNow(), 650);
    return () => window.clearTimeout(timer);
  }, [config, open, saveNow]);

  const updateConfig = useCallback((updater: (prev: EditConfig) => EditConfig) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      configRef.current = next;
      dirtyRef.current = true;
      return next;
    });
  }, []);

  const updateClip = useCallback(
    (filename: string, updater: (clip: EditClip) => EditClip) => {
      updateConfig((prev) => ({
        ...prev,
        clips: prev.clips.map((clip) => (clip.filename === filename ? updater(clip) : clip)),
      }));
    },
    [updateConfig],
  );

  const updateSelectedStyle = useCallback(
    (patch: Partial<EditTextStyle>) => {
      if (!selected) return;
      updateClip(selected.filename, (clip) => ({
        ...clip,
        text: { ...clip.text, style: { ...clip.text.style, ...patch } },
      }));
    },
    [selected, updateClip],
  );

  const removeClip = useCallback(
    (filename: string) => {
      updateConfig((prev) => ({ ...prev, clips: prev.clips.filter((clip) => clip.filename !== filename) }));
      if (selectedFilename === filename) {
        const next = config?.clips.find((clip) => clip.filename !== filename);
        setSelectedFilename(next?.filename ?? null);
      }
    },
    [config, selectedFilename, updateConfig],
  );

  const moveClip = useCallback(
    (filename: string, direction: -1 | 1) => {
      updateConfig((prev) => {
        const index = prev.clips.findIndex((clip) => clip.filename === filename);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= prev.clips.length) return prev;
        const clips = [...prev.clips];
        [clips[index], clips[target]] = [clips[target], clips[index]];
        // 第一段没有前置转场
        return { ...prev, clips: clips.map((clip, i) => (i === 0 ? { ...clip, transition: 'none' } : clip)) };
      });
    },
    [updateConfig],
  );

  const addClip = useCallback(
    (meta: EditVideoMeta) => {
      updateConfig((prev) => ({
        ...prev,
        clips: [
          ...prev.clips,
          clipFromMeta(meta, prev.clips.length, prev.defaultTransition, prev.defaultTransitionDuration),
        ],
      }));
      setSelectedFilename(meta.filename);
      setAddOpen(false);
    },
    [updateConfig],
  );

  const applyTransitionToAll = useCallback(
    (transition: EditTransition, duration: number) => {
      updateConfig((prev) => ({
        ...prev,
        defaultTransition: transition,
        defaultTransitionDuration: duration,
        clips: prev.clips.map((clip, index) =>
          index === 0 ? { ...clip, transition: 'none', transitionDuration: duration } : { ...clip, transition, transitionDuration: duration },
        ),
      }));
    },
    [updateConfig],
  );

  const stopPreview = useCallback(() => {
    setPlaying(false);
  }, []);

  const handleClose = useCallback(async () => {
    stopPreview();
    await saveNow();
    onClose();
  }, [onClose, saveNow, stopPreview]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        void handleClose();
      } else if (event.key === ' ') {
        const target = event.target as HTMLElement | null;
        if (target && /input|textarea|select|button/i.test(target.tagName)) return;
        event.preventDefault();
        setPlaying((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleClose]);

  /* 导出任务轮询 */
  useEffect(() => {
    if (!job || (job.status !== 'queued' && job.status !== 'processing')) return;
    let stopped = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/edit/export/${encodeURIComponent(job.id)}`,
          { cache: 'no-store' },
        );
        const data = (await res.json().catch(() => null)) as { job?: ExportJobInfo; error?: string } | null;
        if (stopped) return;
        if (data?.job) setJob(data.job);
        if (!res.ok) setExportError(data?.error || '读取导出状态失败');
      } catch {
        /* 网络抖动继续轮询 */
      }
    };
    const timer = window.setInterval(() => void poll(), 1200);
    void poll();
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [job, projectId]);

  const handleExport = useCallback(async () => {
    if (!configRef.current) return;
    setExportError(null);
    setIsExporting(true);
    try {
      await saveNow();
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/edit/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: configRef.current }),
      });
      const data = (await res.json().catch(() => null)) as { job?: ExportJobInfo; error?: string } | null;
      if (!res.ok || !data?.job) throw new Error(data?.error || '创建导出任务失败');
      setJob(data.job);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '创建导出任务失败');
    } finally {
      setIsExporting(false);
    }
  }, [projectId, saveNow]);

  const cancelExport = useCallback(async () => {
    if (!job) return;
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/edit/export/${encodeURIComponent(job.id)}`,
        { method: 'DELETE' },
      );
      const data = (await res.json().catch(() => null)) as { job?: ExportJobInfo; error?: string } | null;
      if (data?.job) setJob(data.job);
      if (!res.ok) setExportError(data?.error || '取消失败');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '取消失败');
    }
  }, [job, projectId]);

  if (!open) return null;

  const available = videos.filter(
    (video) => !config?.clips.some((clip) => clip.filename === video.filename),
  );
  const selectedDuration = selected ? durations[selected.filename] ?? 0 : 0;
  const currentSegment = segmentAt(timeline, time);
  const canExport = Boolean(config?.clips.some((clip) => clip.enabled)) && !loading;
  const jobActive = job?.status === 'queued' || job?.status === 'processing';

  return (
    <div className="fixed inset-0 z-[75] flex flex-col bg-background text-foreground">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border/70 bg-card/60 px-4 backdrop-blur-sm sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <Scissors className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-semibold">剪辑工作台</h1>
              <span className="rounded-full border border-border/70 px-2 py-0.5 text-[10px] text-muted-foreground">MVP</span>
            </div>
            <p className="truncate text-[11px] text-muted-foreground">{projectName} · 直接使用项目原始视频，服务端 FFmpeg 合成</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:flex">
            {saveState === 'saving' || saveState === 'saved' || saveState === 'error' ? (
              saveState === 'error' ? (
                <AlertCircle className="h-3.5 w-3.5 text-destructive" aria-hidden />
              ) : saveState === 'saved' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
              ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              )
            ) : null}
            {saveState === 'saving' ? '保存中…' : saveState === 'saved' ? '已保存' : saveState === 'error' ? '保存失败' : ''}
          </span>
            <button
            type="button"
            onClick={() => void handleClose()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border/70 px-3 text-xs font-medium text-foreground/80 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
            关闭
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* 左：成片预览 + 时间轴 */}
        <main className="flex min-h-0 min-w-0 flex-none flex-col bg-muted/15 p-3 sm:p-5 lg:flex-1 lg:overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-3">
            {loadError ? (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div>
                  <p className="font-medium">剪辑配置加载失败</p>
                  <p className="mt-0.5 text-xs opacity-80">{loadError}</p>
                </div>
              </div>
            ) : loading || !config ? (
              <div className="aspect-video w-full animate-pulse rounded-2xl border border-border bg-card" />
            ) : (
              <>
                <VideoEditPreview config={config} timeline={timeline} time={time} playing={playing} muted={muted} />
                <div className="rounded-xl border border-border/70 bg-card px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        seek(0);
                        setPlaying(false);
                      }}
                      title="从头开始"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const current = segmentAt(timeline, time);
                        const index = current ? timeline.segments.indexOf(current) : -1;
                        if (index > 0) seekSegment(timeline.segments[index - 1]);
                        else seek(0);
                      }}
                      title="上一个片段"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <SkipBack className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlaying((value) => !value)}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform active:scale-95"
                      aria-label={playing ? '暂停' : '播放'}
                    >
                      {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden /> : <Play className="h-4 w-4 fill-current" aria-hidden />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const current = segmentAt(timeline, time);
                        const index = current ? timeline.segments.indexOf(current) : -1;
                        if (index >= 0 && index < timeline.segments.length - 1) seekSegment(timeline.segments[index + 1]);
                        else seek(total);
                      }}
                      title="下一个片段"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <SkipForward className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <span className="ml-1 min-w-[92px] font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatTime(time)} / {formatTime(total)}
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      {currentSegment?.kind === 'intro' ? '片头' : selected?.model || '—'}
                    </span>
                    <div className="ml-auto flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setMuted((value) => !value)}
                        title={muted ? '预览声音已关闭' : '预览声音已开启'}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {muted ? <VolumeX className="h-3.5 w-3.5" aria-hidden /> : <Volume2 className="h-3.5 w-3.5" aria-hidden />}
                      </button>
                    </div>
                  </div>

                  {/* 简化时间轴 */}
                  <div className="mt-2.5">
                    {timeline.segments.length === 0 ? (
                      <p className="py-2 text-center text-[11px] text-muted-foreground">还没有可导出的片段</p>
                    ) : (
                      <div className="relative flex h-10 w-full gap-1 overflow-hidden rounded-lg bg-muted/50 p-1">
                        {timeline.segments.map((segment, index) => {
                          const active = time >= segment.start && time < segment.end;
                          const done = time >= segment.end;
                          const clip = segment.clipIndex != null ? config.clips[segment.clipIndex] : null;
                          const width = total > 0 ? (segment.duration / total) * 100 : 0;
                          return (
                            <button
                              key={`${segment.kind}-${segment.filename ?? index}-${index}`}
                              type="button"
                              onClick={() => {
                                seekSegment(segment);
                                setPlaying(false);
                              }}
                              style={{ width: `${width}%` }}
                              title={`${segment.kind === 'intro' ? '片头' : clip?.model ?? segment.filename} · ${segment.duration.toFixed(1)}s`}
                              className={cn(
                                'relative min-w-[10px] overflow-hidden rounded-md border px-1.5 text-left text-[9px] font-medium transition-colors',
                                active
                                  ? 'border-primary/60 bg-primary/15 text-primary'
                                  : done
                                    ? 'border-border/60 bg-card text-foreground/60'
                                    : 'border-border/50 bg-card/70 text-muted-foreground',
                              )}
                            >
                              <span className="block truncate">{segment.kind === 'intro' ? '片头' : clip?.model ?? '视频'}</span>
                              {active ? (
                                <span
                                  className="absolute inset-y-0 left-0 bg-primary/15"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, ((time - segment.start) / segment.duration) * 100))}%`,
                                  }}
                                />
                              ) : null}
                            </button>
                          );
                        })}
                        <div
                          className="pointer-events-none absolute bottom-0 top-0 w-px bg-primary"
                          style={{ left: `${total > 0 ? (time / total) * 100 : 0}%` }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[10px] text-muted-foreground">
                  <span>预览为近似合成：文字/片头/进度条按最终样式绘制，转场以导出为准。</span>
                  {missing.length > 0 ? (
                    <span className="text-amber-600">已忽略 {missing.length} 个已删除视频的片段</span>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </main>

        {/* 右：属性与剪辑设置 */}
        <aside className="flex w-full shrink-0 flex-col border-t border-border/70 bg-background lg:h-full lg:w-[400px] lg:border-l lg:border-t-0 xl:w-[440px]">
          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
            {loading || !config ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-xl border border-border bg-card" />
                ))}
              </div>
            ) : (
              <>
                <Section title={`视频片段 · ${config.clips.length}`} icon={<Film className="h-3.5 w-3.5" aria-hidden />}>
                  <div className="space-y-1.5">
                    {config.clips.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">
                        还没有片段，从下方添加项目视频
                      </p>
                    ) : null}
                    {config.clips.map((clip, index) => {
                      const duration = durations[clip.filename] ?? 0;
                      const active = clip.filename === selectedFilename;
                      return (
                        <div
                          key={clip.filename}
                          className={cn(
                            'rounded-lg border p-2 transition-colors',
                            active ? 'border-primary/50 bg-primary/5' : 'border-border/60 bg-card hover:border-border',
                          )}
                        >
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                updateClip(clip.filename, (item) => ({ ...item, enabled: !item.enabled }));
                              }}
                              className={cn(
                                'flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[9px]',
                                clip.enabled ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40 text-transparent',
                              )}
                              title={clip.enabled ? '参与导出' : '已禁用'}
                              aria-pressed={clip.enabled}
                            >
                              <Check className="h-3 w-3" aria-hidden />
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedFilename(clip.filename)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <span className="block truncate text-xs font-medium text-foreground/90">
                                {index + 1}. {clip.model || clip.filename}
                              </span>
                              <span className="block truncate text-[10px] text-muted-foreground">
                                {duration > 0 ? `${duration.toFixed(1)}s` : '读取时长中…'}
                                {clip.end > clip.start ? ` · ${clip.start.toFixed(1)}–${clip.end.toFixed(1)}s` : ' · 全片'}
                              </span>
                            </button>
                            <div className="flex shrink-0 items-center">
                              <button
                                type="button"
                                disabled={index === 0}
                                onClick={() => moveClip(clip.filename, -1)}
                                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-25"
                                title="上移"
                              >
                                <ChevronUp className="h-3 w-3" aria-hidden />
                              </button>
                              <button
                                type="button"
                                disabled={index === config.clips.length - 1}
                                onClick={() => moveClip(clip.filename, 1)}
                                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-25"
                                title="下移"
                              >
                                <ChevronDown className="h-3 w-3" aria-hidden />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeClip(clip.filename)}
                                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                title="从剪辑中移除（不删除原视频）"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setAddOpen((value) => !value)}
                      disabled={available.length === 0}
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {available.length === 0 ? '项目视频已全部加入' : `添加片段（${available.length}）`}
                    </button>
                    {addOpen && available.length > 0 ? (
                      <div className="absolute inset-x-0 top-9 z-10 max-h-48 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl">
                        {available.map((video) => (
                          <button
                            key={video.filename}
                            type="button"
                            onClick={() => addClip(video)}
                            className="block w-full truncate rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
                          >
                            {video.model || video.title || video.originalName}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-border/60 pt-2.5">
                    <Field label="默认转场">
                      <select
                        className={inputClass}
                        value={config.defaultTransition}
                        onChange={(event) => {
                          const value = event.target.value as EditTransition;
                          updateConfig((prev) => ({ ...prev, defaultTransition: value }));
                        }}
                      >
                        {TRANSITIONS.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="转场时长" hint="秒">
                      <input
                        type="number"
                        min={0}
                        max={2}
                        step={0.1}
                        className={inputClass}
                        value={config.defaultTransitionDuration}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            defaultTransitionDuration: Math.max(0, Math.min(2, Number(event.target.value) || 0)),
                          }))
                        }
                      />
                    </Field>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyTransitionToAll(config.defaultTransition, config.defaultTransitionDuration)}
                    className="w-full rounded-lg bg-muted px-2 py-1.5 text-[11px] font-medium text-foreground/80 transition-colors hover:bg-muted/70"
                  >
                    应用为全部片段的转场
                  </button>
                </Section>

                {selected ? (
                  <Section title="片段设置" icon={<Scissors className="h-3.5 w-3.5" aria-hidden />}>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="入点" hint="秒">
                        <input
                          type="number"
                          min={0}
                          max={selectedDuration || undefined}
                          step={0.1}
                          className={inputClass}
                          value={Number(selected.start.toFixed(2))}
                          onChange={(event) => {
                            const start = Math.max(0, Math.min(selectedDuration || 1e9, Number(event.target.value) || 0));
                            updateClip(selected.filename, (clip) => ({
                              ...clip,
                              start,
                              end: clip.end > 0 ? Math.max(start, clip.end) : 0,
                            }));
                          }}
                        />
                      </Field>
                      <Field label="出点" hint="留空 = 片尾">
                        <input
                          type="number"
                          min={0}
                          max={selectedDuration || undefined}
                          step={0.1}
                          className={inputClass}
                          value={selected.end > 0 ? Number(selected.end.toFixed(2)) : ''}
                          placeholder="片尾"
                          onChange={(event) => {
                            const value = event.target.value;
                            const end = value === '' ? 0 : Math.max(0, Number(value) || 0);
                            updateClip(selected.filename, (clip) => ({ ...clip, end }));
                          }}
                        />
                      </Field>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateClip(selected.filename, (clip) => ({ ...clip, start: 0 }))}
                        className="flex-1 rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground hover:bg-muted"
                      >
                        从开头
                      </button>
                      <button
                        type="button"
                        onClick={() => updateClip(selected.filename, (clip) => ({ ...clip, end: 0 }))}
                        className="flex-1 rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground hover:bg-muted"
                      >
                        到片尾
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const segment = timeline.segments.find(
                            (item) => item.kind === 'clip' && item.filename === selected.filename,
                          );
                          if (segment) seekSegment(segment);
                          setPlaying(true);
                        }}
                        className="flex-1 rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground hover:bg-muted"
                      >
                        预览本段
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="模型名称">
                        <input
                          className={inputClass}
                          value={selected.model}
                          onChange={(event) =>
                            updateClip(selected.filename, (clip) => ({ ...clip, model: event.target.value.slice(0, 80) }))
                          }
                        />
                      </Field>
                      <Field label="版本">
                        <input
                          className={inputClass}
                          value={selected.modelVersion}
                          onChange={(event) =>
                            updateClip(selected.filename, (clip) => ({ ...clip, modelVersion: event.target.value.slice(0, 80) }))
                          }
                        />
                      </Field>
                      <Field label="成本 USD">
                        <input
                          type="number"
                          step={0.0001}
                          className={inputClass}
                          value={selected.costUSD ?? ''}
                          placeholder="未记录"
                          onChange={(event) =>
                            updateClip(selected.filename, (clip) => ({
                              ...clip,
                              costUSD: event.target.value === '' ? null : Math.max(0, Number(event.target.value) || 0),
                            }))
                          }
                        />
                      </Field>
                      <Field label="生成耗时 ms">
                        <input
                          type="number"
                          step={100}
                          className={inputClass}
                          value={selected.durationMs ?? ''}
                          placeholder="未记录"
                          onChange={(event) =>
                            updateClip(selected.filename, (clip) => ({
                              ...clip,
                              durationMs: event.target.value === '' ? null : Math.max(0, Number(event.target.value) || 0),
                            }))
                          }
                        />
                      </Field>
                      <Field label="评分 1-5">
                        <input
                          type="number"
                          min={0}
                          max={5}
                          step={0.1}
                          className={inputClass}
                          value={selected.rating ?? ''}
                          placeholder="未评分"
                          onChange={(event) =>
                            updateClip(selected.filename, (clip) => ({
                              ...clip,
                              rating: event.target.value === '' ? null : Math.max(0, Math.min(5, Number(event.target.value) || 0)),
                            }))
                          }
                        />
                      </Field>
                      <Field label="转场（进入本段）">
                        <select
                          className={inputClass}
                          value={selected.transition}
                          disabled={selectedIndex === 0 && !config.intro.enabled}
                          onChange={(event) =>
                            updateClip(selected.filename, (clip) => ({
                              ...clip,
                              transition: event.target.value as EditTransition,
                            }))
                          }
                        >
                          {TRANSITIONS.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <Field label="本段转场时长" hint="秒">
                      <input
                        type="number"
                        min={0}
                        max={2}
                        step={0.1}
                        className={inputClass}
                        value={selected.transitionDuration}
                        onChange={(event) =>
                          updateClip(selected.filename, (clip) => ({
                            ...clip,
                            transitionDuration: Math.max(0, Math.min(2, Number(event.target.value) || 0)),
                          }))
                        }
                      />
                    </Field>

                    <div className="space-y-1 border-t border-border/60 pt-2">
                      <p className="text-[11px] font-medium text-muted-foreground">文字内容</p>
                      <div className="grid grid-cols-2 gap-x-2">
                        {(
                          [
                            ['showModel', '模型名称'],
                            ['showVersion', '版本'],
                            ['showCost', '成本'],
                            ['showDuration', '生成耗时'],
                            ['showRating', '评分'],
                            ['showNotes', '备注'],
                          ] as const
                        ).map(([key, label]) => (
                          <Toggle
                            key={key}
                            label={label}
                            checked={selected.text[key]}
                            onChange={(value) =>
                              updateClip(selected.filename, (clip) => ({
                                ...clip,
                                text: { ...clip.text, [key]: value },
                              }))
                            }
                          />
                        ))}
                      </div>
                      <Field label="备注">
                        <input
                          className={inputClass}
                          value={selected.text.note}
                          placeholder={selected.notes || '补充一句备注'}
                          onChange={(event) =>
                            updateClip(selected.filename, (clip) => ({
                              ...clip,
                              text: { ...clip.text, note: event.target.value.slice(0, 200) },
                            }))
                          }
                        />
                      </Field>
                    </div>

                    <div className="space-y-2 border-t border-border/60 pt-2">
                      <Toggle
                        label="使用独立文字样式"
                        checked={Boolean(selected.text.style)}
                        onChange={(value) =>
                          updateClip(selected.filename, (clip) => ({
                            ...clip,
                            text: { ...clip.text, style: value ? { color: '#ffd166', fontSize: 40 } : undefined },
                          }))
                        }
                      />
                      {selected.text.style ? (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            <Field label="字体">
                              <select
                                className={inputClass}
                                value={selected.text.style.fontFamily ?? config.textStyle.fontFamily}
                                onChange={(event) =>
                                  updateSelectedStyle({ fontFamily: event.target.value as EditFontFamily })
                                }
                              >
                                {FONTS.map((item) => (
                                  <option key={item.value} value={item.value}>
                                    {item.label}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="字号">
                              <input
                                type="number"
                                min={16}
                                max={160}
                                className={inputClass}
                                value={selected.text.style.fontSize ?? config.textStyle.fontSize}
                                onChange={(event) =>
                                  updateSelectedStyle({
                                    fontSize: Math.max(16, Math.min(160, Number(event.target.value) || 40)),
                                  })
                                }
                              />
                            </Field>
                            <Field label="字重">
                              <select
                                className={inputClass}
                                value={selected.text.style.fontWeight ?? config.textStyle.fontWeight}
                                onChange={(event) =>
                                  updateSelectedStyle({ fontWeight: event.target.value === 'normal' ? 'normal' : 'bold' })
                                }
                              >
                                <option value="bold">粗体</option>
                                <option value="normal">常规</option>
                              </select>
                            </Field>
                            <Field label="位置">
                              <select
                                className={inputClass}
                                value={selected.text.style.position ?? config.textStyle.position}
                                onChange={(event) =>
                                  updateSelectedStyle({ position: event.target.value as EditTextPosition })
                                }
                              >
                                {POSITIONS.map((item) => (
                                  <option key={item.value} value={item.value}>
                                    {item.label}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="文字颜色">
                              <input
                                type="color"
                                className="h-8 w-full cursor-pointer rounded-lg border border-border bg-background p-0.5"
                                value={selected.text.style.color ?? config.textStyle.color}
                                onChange={(event) => updateSelectedStyle({ color: event.target.value })}
                              />
                            </Field>
                            <Field label="背景颜色">
                              <input
                                type="color"
                                className="h-8 w-full cursor-pointer rounded-lg border border-border bg-background p-0.5"
                                value={selected.text.style.backgroundColor ?? config.textStyle.backgroundColor}
                                onChange={(event) => updateSelectedStyle({ backgroundColor: event.target.value })}
                              />
                            </Field>
                            <Field label="背景不透明度" hint="0-100">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                className={inputClass}
                                value={selected.text.style.backgroundOpacity ?? config.textStyle.backgroundOpacity}
                                onChange={(event) =>
                                  updateSelectedStyle({
                                    backgroundOpacity: Math.max(0, Math.min(100, Number(event.target.value) || 0)),
                                  })
                                }
                              />
                            </Field>
                            <Field label="描边宽度" hint="px">
                              <input
                                type="number"
                                min={0}
                                max={8}
                                step={0.5}
                                className={inputClass}
                                value={selected.text.style.strokeWidth ?? config.textStyle.strokeWidth}
                                onChange={(event) =>
                                  updateSelectedStyle({
                                    strokeWidth: Math.max(0, Math.min(8, Number(event.target.value) || 0)),
                                  })
                                }
                              />
                            </Field>
                            <Field label="描边颜色">
                              <input
                                type="color"
                                className="h-8 w-full cursor-pointer rounded-lg border border-border bg-background p-0.5"
                                value={selected.text.style.strokeColor ?? config.textStyle.strokeColor}
                                onChange={(event) => updateSelectedStyle({ strokeColor: event.target.value })}
                              />
                            </Field>
                          </div>
                          <div className="grid grid-cols-2 gap-x-2">
                            <Toggle
                              label="文字阴影"
                              checked={selected.text.style.shadow ?? config.textStyle.shadow}
                              onChange={(value) => updateSelectedStyle({ shadow: value })}
                            />
                            <Toggle
                              label="显示本段文字"
                              checked={selected.text.style.visible ?? config.textStyle.visible}
                              onChange={(value) => updateSelectedStyle({ visible: value })}
                            />
                          </div>
                        </>
                      ) : null}
                    </div>
                  </Section>
                ) : null}

                <Section title="全局文字样式" icon={<span className="text-[13px] font-semibold">Aa</span>} defaultOpen={false}>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="字体">
                      <select
                        className={inputClass}
                        value={config.textStyle.fontFamily}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: { ...prev.textStyle, fontFamily: event.target.value as EditFontFamily },
                          }))
                        }
                      >
                        {FONTS.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="字号">
                      <input
                        type="number"
                        min={16}
                        max={160}
                        className={inputClass}
                        value={config.textStyle.fontSize}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: { ...prev.textStyle, fontSize: Math.max(16, Math.min(160, Number(event.target.value) || 40)) },
                          }))
                        }
                      />
                    </Field>
                    <Field label="字重">
                      <select
                        className={inputClass}
                        value={config.textStyle.fontWeight}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: { ...prev.textStyle, fontWeight: event.target.value === 'normal' ? 'normal' : 'bold' },
                          }))
                        }
                      >
                        <option value="bold">粗体</option>
                        <option value="normal">常规</option>
                      </select>
                    </Field>
                    <Field label="位置">
                      <select
                        className={inputClass}
                        value={config.textStyle.position}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: { ...prev.textStyle, position: event.target.value as EditTextPosition },
                          }))
                        }
                      >
                        {POSITIONS.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="文字颜色">
                      <input
                        type="color"
                        className="h-8 w-full cursor-pointer rounded-lg border border-border bg-background p-0.5"
                        value={config.textStyle.color}
                        onChange={(event) =>
                          updateConfig((prev) => ({ ...prev, textStyle: { ...prev.textStyle, color: event.target.value } }))
                        }
                      />
                    </Field>
                    <Field label="背景颜色">
                      <input
                        type="color"
                        className="h-8 w-full cursor-pointer rounded-lg border border-border bg-background p-0.5"
                        value={config.textStyle.backgroundColor}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: { ...prev.textStyle, backgroundColor: event.target.value },
                          }))
                        }
                      />
                    </Field>
                    <Field label="背景不透明度" hint="0-100">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className={inputClass}
                        value={config.textStyle.backgroundOpacity}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: {
                              ...prev.textStyle,
                              backgroundOpacity: Math.max(0, Math.min(100, Number(event.target.value) || 0)),
                            },
                          }))
                        }
                      />
                    </Field>
                    <Field label="描边宽度" hint="px">
                      <input
                        type="number"
                        min={0}
                        max={8}
                        step={0.5}
                        className={inputClass}
                        value={config.textStyle.strokeWidth}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: { ...prev.textStyle, strokeWidth: Math.max(0, Math.min(8, Number(event.target.value) || 0)) },
                          }))
                        }
                      />
                    </Field>
                    <Field label="描边颜色">
                      <input
                        type="color"
                        className="h-8 w-full cursor-pointer rounded-lg border border-border bg-background p-0.5"
                        value={config.textStyle.strokeColor}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            textStyle: { ...prev.textStyle, strokeColor: event.target.value },
                          }))
                        }
                      />
                    </Field>
                  </div>
                  <Toggle
                    label="文字阴影"
                    checked={config.textStyle.shadow}
                    onChange={(value) =>
                      updateConfig((prev) => ({ ...prev, textStyle: { ...prev.textStyle, shadow: value } }))
                    }
                  />
                  <Toggle
                    label="显示文字图层"
                    checked={config.textStyle.visible}
                    onChange={(value) =>
                      updateConfig((prev) => ({ ...prev, textStyle: { ...prev.textStyle, visible: value } }))
                    }
                  />
                  <Toggle
                    label="显示片段进度条"
                    checked={config.progress.show}
                    onChange={(value) => updateConfig((prev) => ({ ...prev, progress: { show: value } }))}
                  />
                </Section>

                <Section title="四宫格片头" icon={<span className="text-[13px] font-semibold">▦</span>} defaultOpen={false}>
                  <Toggle
                    label="启用片头"
                    checked={config.intro.enabled}
                    onChange={(value) => updateConfig((prev) => ({ ...prev, intro: { ...prev.intro, enabled: value } }))}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="时长" hint="秒">
                      <input
                        type="number"
                        min={0.5}
                        max={10}
                        step={0.1}
                        className={inputClass}
                        value={config.intro.duration}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            intro: { ...prev.intro, duration: Math.max(0.5, Math.min(10, Number(event.target.value) || 2)) },
                          }))
                        }
                      />
                    </Field>
                    <Field label="边框粗细" hint="px">
                      <input
                        type="number"
                        min={0}
                        max={20}
                        className={inputClass}
                        value={config.intro.borderWidth}
                        onChange={(event) =>
                          updateConfig((prev) => ({
                            ...prev,
                            intro: { ...prev.intro, borderWidth: Math.max(0, Math.min(20, Number(event.target.value) || 0)) },
                          }))
                        }
                      />
                    </Field>
                  </div>
                  <Field label="边框颜色">
                    <input
                      type="color"
                      className="h-8 w-full cursor-pointer rounded-lg border border-border bg-background p-0.5"
                      value={config.intro.borderColor}
                      onChange={(event) =>
                        updateConfig((prev) => ({ ...prev, intro: { ...prev.intro, borderColor: event.target.value } }))
                      }
                    />
                  </Field>
                  <Field label="对比主题 / Prompt">
                    <textarea
                      className="min-h-[58px] w-full resize-y rounded-lg border border-border/70 bg-background px-2.5 py-2 text-xs outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/15"
                      value={config.intro.topic}
                      maxLength={200}
                      onChange={(event) =>
                        updateConfig((prev) => ({ ...prev, intro: { ...prev.intro, topic: event.target.value.slice(0, 200) } }))
                      }
                    />
                  </Field>
                  <Toggle
                    label="显示主题"
                    checked={config.intro.showTopic}
                    onChange={(value) => updateConfig((prev) => ({ ...prev, intro: { ...prev.intro, showTopic: value } }))}
                  />
                  <Toggle
                    label="显示模型名称"
                    checked={config.intro.showModelNames}
                    onChange={(value) =>
                      updateConfig((prev) => ({ ...prev, intro: { ...prev.intro, showModelNames: value } }))
                    }
                  />
                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    片头使用参与片段的前四个视频首帧，按原始比例居中，不拉伸；不足四个时留空位。
                  </p>
                </Section>

                <Section title="导出" icon={<Download className="h-3.5 w-3.5" aria-hidden />}>
                  <div className="flex items-center justify-between rounded-lg bg-muted/50 px-2.5 py-2 text-[11px]">
                    <span className="text-muted-foreground">输出</span>
                    <span className="font-medium text-foreground/90">MP4 · H.264 · 1920×1080 · 30fps</span>
                  </div>
                  <Toggle
                    label="静音（不保留原始音轨）"
                    checked={config.output.mute}
                    onChange={(value) =>
                      updateConfig((prev) => ({ ...prev, output: { ...prev.output, mute: value } }))
                    }
                  />
                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    片头、文字、转场与四宫格需要重新编码；输出使用高质量 CRF 18，原始视频不会被修改。
                  </p>

                  {exportError ? (
                    <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-[11px] text-destructive">
                      {exportError}
                    </p>
                  ) : null}

                  {job ? (
                    <div className="space-y-2 rounded-lg border border-border/70 bg-muted/30 p-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-foreground/90">
                          {job.status === 'queued'
                            ? '等待导出…'
                            : job.status === 'processing'
                              ? '正在合成…'
                              : job.status === 'done'
                                ? '导出完成'
                                : job.status === 'cancelled'
                                  ? '已取消'
                                  : '导出失败'}
                        </span>
                        {job.status === 'processing' || job.status === 'queued' ? (
                          <button type="button" onClick={() => void cancelExport()} className="text-destructive hover:underline">
                            取消
                          </button>
                        ) : null}
                      </div>
                      {job.status === 'processing' || job.status === 'queued' ? (
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-[width]"
                            style={{ width: `${Math.max(2, job.progress)}%` }}
                          />
                        </div>
                      ) : null}
                      {job.status === 'processing' ? (
                        <p className="font-mono text-[10px] text-muted-foreground">{job.progress.toFixed(0)}%</p>
                      ) : null}
                      {job.status === 'done' ? (
                        <>
                          <div className="grid grid-cols-3 gap-1 text-[10px] text-muted-foreground">
                            <span>{job.width ?? 1920}×{job.height ?? 1080}</span>
                            <span>{formatTime(job.duration ?? 0)}</span>
                            <span>{formatBytes(job.size)}</span>
                          </div>
                          <a
                            href={`/api/projects/${encodeURIComponent(projectId)}/edit/export/${encodeURIComponent(job.id)}/download`}
                            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden />
                            下载 MP4
                          </a>
                        </>
                      ) : null}
                      {job.status === 'failed' && job.error ? (
                        <p className="text-[10px] leading-relaxed text-destructive">{job.error}</p>
                      ) : null}
                      {job.status === 'failed' || job.status === 'cancelled' ? (
                        <button
                          type="button"
                          onClick={() => void handleExport()}
                          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                          重新导出
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => void handleExport()}
                    disabled={!canExport || isExporting || jobActive}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-xs font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isExporting || jobActive ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden />
                    )}
                    {job?.status === 'done' ? '再次导出' : '导出完整视频'}
                  </button>
                </Section>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
