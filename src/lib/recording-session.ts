/**
 * MediaRecorder 会话：分片收集、停止下载、暂停/恢复、长录制提醒。
 *
 * 从 video-wall 里抽出来，减少组件对 MediaRecorder 事件与 chunk 生命周期的
 * 直接依赖；`create` / `download` / `filename` 均可注入，便于单测不启浏览器。
 */
import {
  createTabRecorder,
  downloadRecording,
  recordingFilename,
  type CreatedRecorder,
  type RecorderMeta,
} from './screen-recorder';

export interface RecordingSessionOptions {
  stream: MediaStream;
  /** 注入点：默认 createTabRecorder，测试可替换为假录制器 */
  create?: (stream: MediaStream) => CreatedRecorder | null;
  download?: (blob: Blob, filename: string) => void;
  filename?: (mime: string) => string;
  onSaved?: (mime: string) => void;
  onLongRecording?: () => void;
  /** 0 表示不启用长录制提醒（测试用） */
  longWarningMs?: number;
}

export class RecordingSession {
  readonly meta: RecorderMeta;
  private readonly rec: MediaRecorder;
  private readonly download: (blob: Blob, filename: string) => void;
  private readonly filename: (mime: string) => string;
  private readonly onSaved?: (mime: string) => void;
  private readonly onLongRecording?: () => void;
  private readonly longWarningMs: number;
  private chunks: Blob[] = [];
  private warningTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: RecordingSessionOptions) {
    const created = (options.create ?? createTabRecorder)(options.stream);
    if (!created) throw new Error('当前浏览器不支持 MediaRecorder');
    this.rec = created.recorder;
    this.meta = created.meta;
    this.download = options.download ?? downloadRecording;
    this.filename = options.filename ?? ((mime) => recordingFilename(mime));
    this.onSaved = options.onSaved;
    this.onLongRecording = options.onLongRecording;
    this.longWarningMs = options.longWarningMs ?? 10 * 60 * 1000;

    this.rec.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.rec.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.rec.mimeType || 'video/webm' });
      this.chunks = [];
      if (blob.size > 0) {
        this.download(blob, this.filename(this.rec.mimeType));
        this.onSaved?.(this.rec.mimeType);
      }
    };
  }

  get state(): RecorderStateLike {
    return this.rec.state;
  }

  get mimeType(): string {
    return this.rec.mimeType;
  }

  start(timeslice = 1000): void {
    if (this.rec.state !== 'inactive') return;
    this.chunks = [];
    this.rec.start(timeslice);
    if (this.longWarningMs > 0 && this.onLongRecording) {
      if (this.warningTimer !== null) clearTimeout(this.warningTimer);
      this.warningTimer = setTimeout(() => {
        this.warningTimer = null;
        this.onLongRecording?.();
      }, this.longWarningMs);
    }
  }

  pause(): boolean {
    if (this.rec.state !== 'recording') return false;
    this.rec.pause();
    return true;
  }

  resume(): boolean {
    if (this.rec.state !== 'paused') return false;
    this.rec.resume();
    return true;
  }

  /** 停止并触发 onstop（生成 Blob + 下载）；重复调用安全 */
  stop(): void {
    if (this.warningTimer !== null) {
      clearTimeout(this.warningTimer);
      this.warningTimer = null;
    }
    if (this.rec.state !== 'inactive') this.rec.stop();
  }
}

/** 与 src/lib/recording-stage.ts 的 RecorderState 保持同构（避免循环依赖） */
type RecorderStateLike = 'inactive' | 'recording' | 'paused';
