/**
 * 整实例备份
 * GET /api/backup → application/zip（全部项目 + 文件）
 *
 * 与单项目导出同格式（kind=instance，projects/* 下多份清单），
 * 恢复走 POST /api/backup/restore（新增语义，不覆盖现有项目）。
 */
import { NextRequest, NextResponse } from 'next/server';
import { createReadStream } from 'fs';
import { Readable } from 'stream';
import { buildBackupArchive, cleanupArchive } from '@/lib/backup';
import { requireAuth } from '@/lib/auth';
import { listProjectIds } from '@/lib/project-store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const ids = await listProjectIds();
  if (ids.length === 0) {
    return NextResponse.json(
      { error: '当前实例没有可备份的项目' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let archive;
  try {
    archive = await buildBackupArchive(ids, 'instance');
  } catch (err) {
    console.error('[backup] 构建备份失败', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '备份失败' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const stream = createReadStream(archive.filePath);
  stream.on('close', () => void cleanupArchive(archive.filePath));
  stream.on('error', () => void cleanupArchive(archive.filePath));

  return new NextResponse(Readable.toWeb(stream) as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Length': String(archive.size),
      'Content-Disposition': `attachment; filename="${archive.filename}"`,
      'Cache-Control': 'no-store',
      'X-Backup-Projects': String(ids.length),
      'X-Backup-Missing': String(archive.missing.length),
    },
  });
}
