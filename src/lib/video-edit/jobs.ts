/**
 * 导出任务管理（MVP）：
 * - 进程内单并发队列（最多 1 个 ffmpeg），不引入 Redis/数据库；
 * - 任务状态：queued / processing / done / failed / cancelled；
 * - 成功产物保留在 data/exports/<jobId>/out.mp4 + meta.json，24 小时后清理；
 * - 失败/取消删除整个工作目录，避免残留大文件；
 * - 服务重启后从 meta.json 恢复最近 24 小时已完成任务（进行中的任务无法恢复，启动时清理）。
 */
import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { DATA_DIR, projectFilesDir, readProject } from '@/lib/project-store';
import { EditConfig } from './types';
import { normalizeEditConfig } from './normalize';
import { EditError, clearProjectPaths, preparePlan, renderPlan } from './ffmpeg';

export type ExportStatus = 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';

export interface ExportJob {
  id: string;
  projectId: string;
  projectName: string;
  status: ExportStatus;
  progress: number;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  size?: number;
  duration?: number;
  width?: number;
  height?: number;
  error?: string;
  downloadName?: string;
}

interface InternalJob extends ExportJob {
  config: EditConfig;
  workDir: string;
  outputPath: string;
  abort: AbortController;
  timer?: NodeJS.Timeout;
  timedOut?: boolean;
}

const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
const MAX_QUEUE = 3;
const JOB_TIMEOUT_MS = 30 * 60 * 1000;
const KEEP_DONE_MS = 24 * 60 * 60 * 1000;

const jobs = new Map<string, InternalJob>();
const queue: string[] = [];
let running = false;
let lastCleanupAt = 0;
let cleanupPromise: Promise<void> | null = null;

function publicJob(job: InternalJob): ExportJob {
  const {
    id,
    projectId,
    projectName,
    status,
    progress,
    createdAt,
    startedAt,
    finishedAt,
    size,
    duration,
    width,
    height,
    error,
    downloadName,
  } = job;
  return {
    id,
    projectId,
    projectName,
    status,
    progress: Math.round(progress * 10) / 10,
    createdAt,
    ...(startedAt ? { startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    ...(size != null ? { size } : {}),
    ...(duration != null ? { duration } : {}),
    ...(width != null ? { width } : {}),
    ...(height != null ? { height } : {}),
    ...(error ? { error } : {}),
    ...(downloadName ? { downloadName } : {}),
  };
}

function safeDownloadName(projectName: string): string {
  const cleaned = projectName.replace(/[\\/:*?"<>|\r\n]/g, ' ').trim().slice(0, 60) || 'omnicompare';
  return `${cleaned}-对比视频.mp4`;
}

export function getJob(jobId: string): ExportJob | null {
  const job = jobs.get(jobId);
  return job ? publicJob(job) : null;
}

export function listJobs(projectId: string): ExportJob[] {
  return [...jobs.values()]
    .filter((job) => job.projectId === projectId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(publicJob);
}

export function getJobOutput(jobId: string): { job: ExportJob; outputPath: string } | null {
  const job = jobs.get(jobId);
  if (!job || job.status !== 'done') return null;
  return { job: publicJob(job), outputPath: job.outputPath };
}

export function cancelJob(jobId: string): ExportJob | null {
  const job = jobs.get(jobId);
  if (!job) return null;
  if (job.status === 'queued' || job.status === 'processing') {
    const wasQueued = job.status === 'queued';
    job.abort.abort();
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    job.progress = 0;
    const index = queue.indexOf(jobId);
    if (index >= 0) queue.splice(index, 1);
    if (wasQueued) {
      void fsp.rm(job.workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
  return publicJob(job);
}

export async function createExportJob(
  projectId: string,
  config: EditConfig,
): Promise<ExportJob> {
  await ensureCleanup();
  const active = [...jobs.values()].filter(
    (j) => j.projectId === projectId && (j.status === 'queued' || j.status === 'processing'),
  );
  if (active.length > 0) {
    throw new EditError('export_running', '该项目已有导出任务正在进行');
  }
  if (queue.length >= MAX_QUEUE) {
    throw new EditError('queue_full', '导出队列已满，请稍后再试');
  }
  const project = await readProject(projectId).catch(() => null);
  if (!project) throw new EditError('project_missing', '项目不存在');
  const allowed = new Set(
    project.items.filter((it) => it.kind === 'video').map((it) => it.file.filename),
  );
  const normalized = normalizeEditConfig(config, allowed);
  if (!normalized.clips.some((c) => c.enabled)) {
    throw new EditError('no_clips', '没有可导出的已启用片段');
  }

  const id = randomUUID();
  const workDir = path.join(EXPORTS_DIR, id);
  await fsp.mkdir(workDir, { recursive: true });
  const outputPath = path.join(workDir, 'out.mp4');
  const job: InternalJob = {
    id,
    projectId,
    projectName: project.name,
    status: 'queued',
    progress: 0,
    createdAt: new Date().toISOString(),
    downloadName: safeDownloadName(project.name),
    config: normalized,
    workDir,
    outputPath,
    abort: new AbortController(),
  };
  jobs.set(id, job);
  queue.push(id);
  void pump();
  return publicJob(job);
}

async function pump(): Promise<void> {
  if (running) return;
  const nextId = queue.shift();
  if (!nextId) return;
  const job = jobs.get(nextId);
  if (!job || job.status !== 'queued') {
    void pump();
    return;
  }
  running = true;
  job.status = 'processing';
  job.startedAt = new Date().toISOString();
  job.progress = 1;
  job.timer = setTimeout(() => {
    job.timedOut = true;
    job.abort.abort();
  }, JOB_TIMEOUT_MS);
  try {
    const project = await readProject(job.projectId);
    if (!project) throw new EditError('project_missing', '项目不存在');
    const plan = await preparePlan(project, job.config, job.workDir, job.outputPath);
    job.duration = plan.totalDuration;
    const result = await renderPlan(plan, {
      signal: job.abort.signal,
      onProgress: (p) => {
        job.progress = Math.min(99, Math.max(1, p.percent));
      },
    });
    const stat = await fsp.stat(job.outputPath);
    if (stat.size < 1024) throw new EditError('empty_output', '导出文件为空');
    job.status = 'done';
    job.progress = 100;
    job.size = stat.size;
    job.duration = result.duration;
    job.width = 1920;
    job.height = 1080;
    job.finishedAt = new Date().toISOString();
    await fsp.writeFile(
      path.join(job.workDir, 'meta.json'),
      JSON.stringify(publicJob(job), null, 2),
      'utf8',
    );
    await cleanupWorkDir(job.workDir, true);
  } catch (err) {
    const aborted = job.abort.signal.aborted;
    job.status = aborted && !job.timedOut ? 'cancelled' : 'failed';
    job.error = job.timedOut
      ? '导出超时（30 分钟），已终止'
      : err instanceof EditError
        ? err.message
        : err instanceof Error
          ? err.message
          : '导出失败';
    job.finishedAt = new Date().toISOString();
    job.progress = aborted ? 0 : job.progress;
    await cleanupWorkDir(job.workDir, false);
  } finally {
    if (job.timer) clearTimeout(job.timer);
    clearProjectPaths(job.projectId);
    running = false;
    void pump();
  }
}

/** 成功后只保留 out.mp4/meta.json/font 等必要文件；失败则整个目录删除 */
async function cleanupWorkDir(workDir: string, keepOutput: boolean): Promise<void> {
  if (!keepOutput) {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    return;
  }
  const keep = new Set(['out.mp4', 'meta.json']);
  const entries = await fsp.readdir(workDir).catch(() => [] as string[]);
  await Promise.all(
    entries.filter((name) => !keep.has(name)).map((name) =>
      fsp.rm(path.join(workDir, name), { recursive: true, force: true }).catch(() => {}),
    ),
  );
}

async function ensureCleanup(): Promise<void> {
  const now = Date.now();
  if (lastCleanupAt > 0 && now - lastCleanupAt < 60 * 60 * 1000) return;
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    await fsp.mkdir(EXPORTS_DIR, { recursive: true }).catch(() => {});
    const entries = await fsp.readdir(EXPORTS_DIR, { withFileTypes: true }).catch(() => []);
    const activeIds = new Set(
      [...jobs.values()]
        .filter((job) => job.status === 'queued' || job.status === 'processing')
        .map((job) => job.id),
    );
    for (const entry of entries) {
      if (!entry.isDirectory() || activeIds.has(entry.name)) continue;
      const dir = path.join(EXPORTS_DIR, entry.name);
      const metaPath = path.join(dir, 'meta.json');
      const meta = await fsp.readFile(metaPath, 'utf8').catch(() => null);
      if (meta) {
        try {
          const parsed = JSON.parse(meta) as ExportJob;
          const finished = parsed.finishedAt ? Date.parse(parsed.finishedAt) : 0;
          if (parsed.status === 'done' && now - finished < KEEP_DONE_MS) {
            const outputPath = path.join(dir, 'out.mp4');
            const stat = await fsp.stat(outputPath).catch(() => null);
            if (stat?.isFile() && !jobs.has(parsed.id)) {
              jobs.set(parsed.id, {
                ...parsed,
                config: normalizeEditConfig({}),
                workDir: dir,
                outputPath,
                abort: new AbortController(),
              });
              continue;
            }
            if (stat?.isFile()) continue;
          }
          // 过期 / 非 done 的元数据不再对外可见
          if (parsed.id) jobs.delete(parsed.id);
        } catch {
          /* 损坏的 meta 按临时目录清理 */
        }
      }
      // 进行中任务没有 meta；服务重启后无法恢复，按临时目录清理。
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
    lastCleanupAt = Date.now();
  })().finally(() => {
    cleanupPromise = null;
  });
  return cleanupPromise;
}

/** 服务重启后按需恢复已完成任务（列表/下载前调用） */
export async function ensureJobsLoaded(): Promise<void> {
  await ensureCleanup();
}

/** 测试/诊断用 */
export function exportsDir(): string {
  return EXPORTS_DIR;
}

/** 测试/诊断用：项目文件目录（避免测试脚本自己拼） */
export function projectVideoDir(projectId: string): string {
  return projectFilesDir(projectId);
}
