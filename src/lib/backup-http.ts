/**
 * 导入请求的 HTTP 适配层：项目导入与整实例恢复共用同一套逻辑（格式相同）。
 */
import { NextRequest, NextResponse } from 'next/server';
import { Readable } from 'stream';
import { importBackup, maxImportBytes } from './backup';
import { requireAuth } from './auth';
import { listProjectIds, readProject } from './project-store';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

async function readUpload(
  req: NextRequest,
): Promise<{ stream: Readable; size: number | null } | { error: NextResponse }> {
  const lengthHeader = req.headers.get('content-length');
  const size = lengthHeader ? Number(lengthHeader) : null;
  const limit = maxImportBytes();
  if (size !== null && Number.isFinite(size) && size > limit) {
    return {
      error: NextResponse.json(
        { error: `备份包超过 ${Math.round(limit / 1024 / 1024)}MB 上限` },
        { status: 413, headers: noStore },
      ),
    };
  }

  const contentType = req.headers.get('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) {
      return {
        error: NextResponse.json({ error: '缺少备份文件（字段名 file）' }, { status: 400, headers: noStore }),
      };
    }
    if (file.size > limit) {
      return {
        error: NextResponse.json(
          { error: `备份包超过 ${Math.round(limit / 1024 / 1024)}MB 上限` },
          { status: 413, headers: noStore },
        ),
      };
    }
    return {
      stream: Readable.fromWeb(file.stream() as Parameters<typeof Readable.fromWeb>[0]),
      size: file.size,
    };
  }

  if (!req.body) {
    return { error: NextResponse.json({ error: '请求体为空' }, { status: 400, headers: noStore }) };
  }
  return { stream: Readable.fromWeb(req.body as Parameters<typeof Readable.fromWeb>[0]), size };
}

async function existingNames(): Promise<string[]> {
  const ids = await listProjectIds();
  const names: string[] = [];
  for (const id of ids) {
    try {
      names.push((await readProject(id)).name);
    } catch {
      /* 损坏项目不参与重名判断 */
    }
  }
  return names;
}

/** POST 处理器：?dryRun=1 只预览；否则新增导入（不覆盖任何已有项目） */
export async function handleImportPost(req: NextRequest): Promise<NextResponse> {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const dryRun = req.nextUrl.searchParams.get('dryRun') === '1';
  const upload = await readUpload(req);
  if ('error' in upload) return upload.error;

  try {
    const result = await importBackup(upload.stream, {
      dryRun,
      duplicateNames: await existingNames(),
    });
    return NextResponse.json(result, { status: dryRun ? 200 : 201, headers: noStore });
  } catch (err) {
    console.error('[import] 导入失败', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '导入失败，备份包可能已损坏' },
      { status: 400, headers: noStore },
    );
  }
}
