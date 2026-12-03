/**
 * 项目 / 实例备份（ZIP，格式 v1）
 *
 * 设计目标：导出的包能在另一台 OmniCompare 上真正恢复，而不只是「能下载」。
 *
 * 包结构（与 data/ 目录同构，便于人工排查）：
 *   backup.json                         # 清单：format/version/kind/projects/missing
 *   projects/<原项目id>/manifest.json    # 项目清单（原样）
 *   projects/<原项目id>/files/<文件名>   # 内容、图标、BGM、zip 包目录内的资产
 *
 * 安全与可靠性：
 * - 导入全程流式解压到 `data/projects/.import-*` 暂存目录，校验通过后才原子搬入正式目录；
 *   任何失败都不会触碰已有项目（导入是「新增」，永不覆盖）
 * - 路径逐段校验（复用 zip 上传的 sanitizeZipEntryPath），拒绝 ../、绝对路径、盘符、设备名
 * - 限额：条目数、解压总量、单条目大小；超限立即中止
 * - 导入时项目 id 与全部文件名重新生成 UUID，避免与原实例撞名/撞文件
 * - 清单引用的每个文件必须存在于包内，缺一个就整体拒绝（宁可导入失败，不要半残项目）
 */
import { createReadStream, createWriteStream } from 'fs';
import { promises as fsp } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { once } from 'events';
import { Readable } from 'stream';
import { Unzip, UnzipInflate, Zip, ZipPassThrough, strToU8 } from 'fflate';
import {
  ManifestCorruptError,
  PROJECTS_DIR,
  isSafeFilename,
  normalizeProject,
  projectDir,
  projectFilesDir,
  readProject,
  resolveBundleDir,
  resolveFileAnyProject,
  sanitizeZipEntryPath,
  writeProject,
} from './project-store';
import { FileMeta, MAX_FILE_SIZE, Project, SLOT_MAX } from './types';

export const BACKUP_FORMAT = 'omnicompare-backup';
export const BACKUP_VERSION = 1;

/** 导入包体积上限（原始 zip）：默认 4GB，可用 OMNI_IMPORT_MAX_BYTES 覆盖 */
export function maxImportBytes(): number {
  const raw = Number(process.env.OMNI_IMPORT_MAX_BYTES);
  if (Number.isFinite(raw) && raw >= 1024 * 1024) return Math.floor(raw);
  return 4 * 1024 * 1024 * 1024;
}

const MAX_IMPORT_FILES = 20000;
const MAX_IMPORT_ENTRY = 512 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;

export interface ArchiveResult {
  /** 临时 zip 路径（调用方负责在响应结束后清理所在目录） */
  filePath: string;
  filename: string;
  size: number;
  /** 引用但磁盘上找不到的文件（已写进 backup.json 的 missing 字段） */
  missing: string[];
}

export interface BackupMeta {
  format: string;
  version: number;
  kind: 'project' | 'instance';
  exportedAt: string;
  projects: { id: string; name: string }[];
  missing: string[];
}

/* ============================== 导出 ============================== */

/** 递归列出目录内全部文件（返回相对 dir 的 posix 路径） */
async function walkFiles(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...(await walkFiles(path.join(dir, entry.name), rel)));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

/** 项目内所有需要在备份中出现的文件（去重；含 bundle 目录内资产） */
async function collectProjectFiles(project: Project): Promise<{ rel: string; abs: string }[]> {
  const seen = new Set<string>();
  const out: { rel: string; abs: string }[] = [];

  const addFile = async (filename: string, meta?: FileMeta | null) => {
    if (!filename || seen.has(filename)) return;
    seen.add(filename);
    const resolved = await resolveFileAnyProject(filename);
    if (resolved) {
      out.push({ rel: `files/${filename}`, abs: resolved.absolutePath });
      return;
    }
    // bundle 目录不是文件，走包目录递归
    const dir = await resolveBundleDir(filename);
    if (dir) {
      const inner = await walkFiles(dir);
      for (const sub of inner) {
        out.push({ rel: `files/${filename}/${sub}`, abs: path.join(dir, sub) });
      }
      seen.add(filename);
      return;
    }
    void meta;
  };

  for (const item of project.items) {
    await addFile(item.file.filename, item.file);
    if (item.icon?.filename) await addFile(item.icon.filename, item.icon);
    if (item.kind === 'html' && item.bundle) {
      // bundle 目录即 item.file.filename；addFile 已递归
    }
  }
  if (project.settings.bgm?.filename) await addFile(project.settings.bgm.filename, project.settings.bgm);
  return out;
}

/** 一个可 await 的字节推送器：处理 stream 背压，避免大文件把 zip 全量堆进内存 */
class ByteSink {
  private pending: Promise<void> | null = null;
  constructor(private readonly ws: ReturnType<typeof createWriteStream>) {}

  push(chunk: Uint8Array): void {
    if (!this.ws.write(chunk)) {
      if (!this.pending) {
        this.pending = once(this.ws, 'drain').then(() => {
          this.pending = null;
        });
      }
    }
  }

  async flush(): Promise<void> {
    while (this.pending) await this.pending;
  }
}

/**
 * 构建备份 ZIP（写进 data/projects/.backup-* 临时目录）。
 * kind='project' 时 projectIds 只应有一个。
 */
export async function buildBackupArchive(
  projectIds: string[],
  kind: 'project' | 'instance',
): Promise<ArchiveResult> {
  const staging = path.join(PROJECTS_DIR, `.backup-${randomUUID()}`);
  await fsp.mkdir(staging, { recursive: true });
  const filePath = path.join(staging, 'archive.zip');

  const ws = createWriteStream(filePath);
  let streamError: Error | null = null;
  ws.on('error', (err) => {
    streamError = err;
  });

  let finished!: () => void;
  let failed!: (err: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    finished = resolve;
    failed = reject;
  });

  const sink = new ByteSink(ws);
  const zip = new Zip((err, chunk, final) => {
    if (err) {
      failed(err);
      return;
    }
    if (chunk && chunk.length > 0) sink.push(chunk);
    if (final) finished();
  });

  const meta: BackupMeta = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kind,
    exportedAt: new Date().toISOString(),
    projects: [],
    missing: [],
  };

  try {
    for (const id of projectIds) {
      const project = await readProject(id);
      meta.projects.push({ id, name: project.name });
      const files = await collectProjectFiles(project);
      const present = new Set(files.map((f) => f.rel));

      // 清单中引用了、但收集不到的路径 → 记录 missing（导入端会因此拒绝）
      for (const item of project.items) {
        for (const name of [item.file.filename, item.icon?.filename, item.kind === 'html' && item.bundle ? item.file.filename : null]) {
          if (!name) continue;
          const rel = `files/${name}`;
          const hasFile = present.has(rel) || [...present].some((p) => p.startsWith(`${rel}/`));
          if (!hasFile) meta.missing.push(`${id}:${name}`);
        }
        void item;
      }

      const manifestEntry = new ZipPassThrough(`projects/${id}/manifest.json`);
      zip.add(manifestEntry);
      manifestEntry.push(strToU8(JSON.stringify(project, null, 2)), true);
      await sink.flush();

      for (const file of files) {
        const entry = new ZipPassThrough(`projects/${id}/${file.rel}`);
        zip.add(entry);
        const rs = createReadStream(file.abs);
        for await (const chunk of rs) {
          entry.push(chunk as Uint8Array, false);
          await sink.flush();
          if (streamError) throw streamError;
        }
        entry.push(new Uint8Array(0), true);
        await sink.flush();
        if (streamError) throw streamError;
      }
    }

    const metaEntry = new ZipPassThrough('backup.json');
    zip.add(metaEntry);
    metaEntry.push(strToU8(JSON.stringify(meta, null, 2)), true);
    // fflate 的 final 回调只在 end() 时触发：少了这一行，构建会永远等下去
    zip.end();
    await done;

    ws.end();
    await once(ws, 'finish').catch(() => {});
    const st = await fsp.stat(filePath);
    return {
      filePath,
      filename: `omnicompare-${kind}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.zip`,
      size: st.size,
      missing: meta.missing,
    };
  } catch (err) {
    done.catch(() => {});
    ws.destroy();
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

/* ============================== 导入 ============================== */

export interface ImportedProjectSummary {
  sourceId: string;
  /** 导入后生成的新项目 id（dryRun 时不存在） */
  newId?: string;
  name: string;
  itemCount: number;
  bytes: number;
  /** 与现有项目同名（不阻断，仅提示；导入名会追加「（导入）」） */
  duplicateOf?: string;
}

export interface ImportResult {
  dryRun: boolean;
  projects: ImportedProjectSummary[];
  warnings: string[];
}

class ImportError extends Error {}

interface StagedProject {
  sourceId: string;
  dir: string;
  project: Project;
  bytes: number;
}

/** 流式解压到暂存目录（体积/条目/路径全部校验） */
async function extractArchive(source: Readable, staging: string): Promise<{ files: number; bytes: number }> {
  await fsp.mkdir(staging, { recursive: true });
  let entryCount = 0;
  let declaredTotal = 0;
  let actualTotal = 0;
  const seen = new Set<string>();
  const pendingWrites: Promise<void>[] = [];
  let aborted: Error | null = null;

  const fail = (message: string): never => {
    aborted = new ImportError(message);
    throw aborted;
  };

  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (entry) => {
    if (aborted) return;
    if (entry.name.endsWith('/')) return;
    if (entryCount >= MAX_IMPORT_FILES) fail(`备份包内文件数超过 ${MAX_IMPORT_FILES} 个限制`);
    entryCount += 1;

    const rel = sanitizeZipEntryPath(entry.name);
    if (!(rel === 'backup.json' || rel.startsWith('projects/'))) {
      fail(`备份包包含未知路径：${entry.name}`);
    }
    if (seen.has(rel)) fail(`备份包内存在重复路径：${entry.name}`);
    seen.add(rel);

    declaredTotal += entry.originalSize ?? 0;
    if (declaredTotal > maxImportBytes() * 2) fail('备份包解压后体积超过允许上限');

    const chunks: Uint8Array[] = [];
    let got = 0;
    entry.ondata = (err, chunk, final) => {
      if (aborted) return;
      if (err) fail('无法解析备份包，文件可能已损坏');
      if (chunk && chunk.length > 0) {
        chunks.push(chunk);
        got += chunk.length;
        actualTotal += chunk.length;
        if (got > MAX_IMPORT_ENTRY) fail(`包内单个文件超过 ${MAX_IMPORT_ENTRY / 1024 / 1024}MB 限制`);
        if (actualTotal > maxImportBytes() * 2) fail('备份包解压后体积超过允许上限');
      }
      if (final) {
        if (rel.split('/').length > 12) fail('备份包目录层级过深');
        const target = path.join(staging, rel);
        pendingWrites.push(
          fsp
            .mkdir(path.dirname(target), { recursive: true })
            .then(() => fsp.writeFile(target, Buffer.concat(chunks)))
            .catch((e) => {
              aborted = new ImportError(`写入暂存文件失败：${e instanceof Error ? e.message : String(e)}`);
            }),
        );
      }
    };
    entry.start();
  };

  for await (const chunk of source) {
    if (aborted) break;
    const buf = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as ArrayBuffer);
    unzip.push(buf, false);
  }
  if (!aborted) unzip.push(new Uint8Array(0), true);
  if (aborted) throw aborted;
  await Promise.all(pendingWrites);
  if (aborted) throw aborted;
  return { files: entryCount, bytes: actualTotal };
}

function fail(message: string): never {
  throw new ImportError(message);
}

/** 校验并读取暂存目录里的项目（返回归一化清单 + 文件体积） */
async function stageProject(sourceId: string, staging: string): Promise<StagedProject> {
  const dir = path.join(staging, 'projects', sourceId);
  const manifestPath = path.join(dir, 'manifest.json');
  const rawText = await fsp.readFile(manifestPath, 'utf-8').catch(() => null);
  if (rawText === null) fail(`备份包缺少项目清单：${sourceId}`);
  if (Buffer.byteLength(rawText) > MAX_MANIFEST_BYTES) fail('项目清单过大');
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch (err) {
    throw new ManifestCorruptError(manifestPath, err);
  }
  const project = normalizeProject(raw, sourceId);
  if (project.items.length > SLOT_MAX) fail(`项目「${project.name}」条目数超过 ${SLOT_MAX}`);

  let bytes = 0;
  const checkFile = async (name: string) => {
    if (!isSafeFilename(name)) fail(`非法文件名：${name}`);
    const p = path.join(dir, 'files', name);
    const st = await fsp.stat(p).catch(() => null);
    if (!st) fail(`项目「${project.name}」缺少文件：${name}`);
    if (st.isFile()) {
      if (st.size > MAX_FILE_SIZE) fail(`文件超过 200MB：${name}`);
      bytes += st.size;
      return;
    }
    if (st.isDirectory()) {
      const inner = await walkFiles(p);
      if (inner.length === 0) fail(`zip 包目录为空：${name}`);
      if (!inner.includes('index.html')) fail(`zip 包缺少 index.html：${name}`);
      for (const sub of inner) {
        const s = await fsp.stat(path.join(p, sub));
        bytes += s.size;
      }
      return;
    }
    fail(`非法文件类型：${name}`);
  };

  for (const item of project.items) {
    await checkFile(item.file.filename);
    if (item.icon?.filename) await checkFile(item.icon.filename);
  }
  if (project.settings.bgm?.filename) await checkFile(project.settings.bgm.filename);

  return { sourceId, dir, project, bytes };
}

/** 文件改名：uuid + 原扩展名（扩展名不合法时给 .bin，bundle 保 .html） */
function remapFilename(oldName: string, isBundle: boolean): string {
  const ext = path.extname(oldName).toLowerCase();
  const safeExt = /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : isBundle ? '.html' : '.bin';
  return `${randomUUID()}${safeExt}`;
}

/**
 * 把暂存项目搬到正式目录：全部文件名与项目 id 重生成，清单同步改写。
 * 返回新项目 id。
 */
async function commitStagedProject(staged: StagedProject, suffix: string): Promise<string> {
  const newId = randomUUID();
  const finalFiles = projectFilesDir(newId);
  const srcFiles = path.join(staged.dir, 'files');
  await fsp.mkdir(finalFiles, { recursive: true });

  try {
    const map = new Map<string, string>();
    const seenOld = new Set<string>();
    const nextName = (oldName: string, isBundle: boolean) => {
      const hit = map.get(oldName);
      if (hit) return hit;
      const name = remapFilename(oldName, isBundle);
      map.set(oldName, name);
      return name;
    };

    const moveOne = async (oldName: string, isBundle: boolean) => {
      if (seenOld.has(oldName)) return;
      seenOld.add(oldName);
      const newName = nextName(oldName, isBundle);
      const from = path.join(srcFiles, oldName);
      const to = path.join(finalFiles, newName);
      await fsp.rename(from, to).catch(async () => {
        await fsp.cp(from, to, { recursive: true });
      });
    };

    const project = structuredClone(staged.project);
    project.id = newId;
    project.name = `${project.name}${suffix}`;
    for (const item of project.items) {
      const isBundle = item.kind === 'html' && item.bundle === true;
      const file = { ...item.file, filename: nextName(item.file.filename, isBundle) };
      await moveOne(item.file.filename, isBundle);
      item.file = file;
      if (item.icon?.filename) {
        const iconOld = item.icon.filename;
        const icon = { ...item.icon, filename: nextName(iconOld, false) };
        await moveOne(iconOld, false);
        item.icon = icon;
      }
      item.updatedAt = new Date().toISOString();
    }
    if (project.settings.bgm?.filename) {
      const oldName = project.settings.bgm.filename;
      const bgm = { ...project.settings.bgm, filename: nextName(oldName, false) };
      await moveOne(oldName, false);
      project.settings.bgm = bgm;
    }
    project.updatedAt = new Date().toISOString();
    await writeProject(project);
    return newId;
  } catch (err) {
    // 清单没写成功就不能留下半个项目目录；新 id 一定不属于已有项目，删除安全。
    await fsp.rm(projectDir(newId), { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

/**
 * 导入备份包。
 * - dryRun=true：只校验并返回预览，不写任何文件
 * - 导入是新增语义：每个项目都以新 id 落地，绝不覆盖已有项目
 */
export async function importBackup(
  source: Readable,
  options: { dryRun?: boolean; duplicateNames?: string[] } = {},
): Promise<ImportResult> {
  const staging = path.join(PROJECTS_DIR, `.import-${randomUUID()}`);
  const warnings: string[] = [];
  try {
    await extractArchive(source, staging);
    const metaPath = path.join(staging, 'backup.json');
    const metaText = await fsp.readFile(metaPath, 'utf-8').catch(() => null);
    if (!metaText) fail('不是有效的 OmniCompare 备份包：缺少 backup.json');
    let meta: BackupMeta;
    try {
      meta = JSON.parse(metaText) as BackupMeta;
    } catch {
      fail('backup.json 无法解析');
    }
    if (meta.format !== BACKUP_FORMAT) fail('备份包格式不受支持');
    if (meta.version !== BACKUP_VERSION) fail(`备份包版本 ${meta.version} 不受支持（当前 ${BACKUP_VERSION}）`);

    const dirs = await fsp.readdir(path.join(staging, 'projects'), { withFileTypes: true }).catch(() => []);
    const ids = dirs.filter((d) => d.isDirectory()).map((d) => d.name);
    if (ids.length === 0) fail('备份包内没有项目');

    const staged: StagedProject[] = [];
    for (const id of ids) staged.push(await stageProject(id, staging));

    const duplicates = new Set(options.duplicateNames ?? []);
    const summaries: ImportedProjectSummary[] = staged.map((s) => ({
      sourceId: s.sourceId,
      name: s.project.name,
      itemCount: s.project.items.length,
      bytes: s.bytes,
      ...(duplicates.has(s.project.name) ? { duplicateOf: s.project.name } : {}),
    }));

    if (options.dryRun) {
      if (meta.missing?.length) warnings.push(`原备份有 ${meta.missing.length} 个文件缺失记录`);
      return { dryRun: true, projects: summaries, warnings };
    }

    const committed: string[] = [];
    try {
      for (let i = 0; i < staged.length; i += 1) {
        const suffix = duplicates.has(staged[i].project.name) ? '（导入）' : '';
        const newId = await commitStagedProject(staged[i], suffix);
        committed.push(newId);
        summaries[i] = { ...summaries[i], newId };
      }
    } catch (err) {
      // 多项目导入中途失败：把本次已经落地的项目回滚掉，避免留下「导入了一半」的状态。
      // 只删本次新生成的 id，已有项目永远不会被碰。
      await Promise.all(
        committed.map((id) => fsp.rm(projectDir(id), { recursive: true, force: true }).catch(() => {})),
      );
      throw err;
    }
    return { dryRun: false, projects: summaries, warnings };
  } finally {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

/** 清理导出产生的临时 zip（响应结束后调用） */
export async function cleanupArchive(filePath: string): Promise<void> {
  const dir = path.dirname(filePath);
  if (path.basename(dir).startsWith('.backup-')) {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    return;
  }
  await fsp.rm(filePath, { force: true }).catch(() => {});
}
