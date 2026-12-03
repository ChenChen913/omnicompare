/**
 * 单项目导出
 * GET /api/projects/[id]/export → application/zip（附件下载）
 *
 * 包内容与恢复方式见 src/lib/backup.ts。导出包含清单 + 全部引用文件
 * （内容、卡片图标、背景音乐、zip 页面包目录），可在另一实例直接导入。
 */
import { NextRequest, NextResponse } from 'next/server';
import { createReadStream } from 'fs';
import { Readable } from 'stream';
import { buildBackupArchive, cleanupArchive } from '@/lib/backup';
import { requireAuth } from '@/lib/auth';
import { resolveProjectId } from '@/lib/v2-project-param';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const denied = await requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;

  let archive;
  try {
    archive = await buildBackupArchive([id], 'project');
  } catch (err) {
    console.error('[export] 构建备份失败', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '项目导出失败' },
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
      'X-Backup-Missing': String(archive.missing.length),
    },
  });
}
