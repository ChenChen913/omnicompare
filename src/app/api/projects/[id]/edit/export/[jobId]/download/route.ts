/**
 * 下载导出成片：流式返回，不把大文件读进内存。
 * 只允许访问本项目中状态为 done 的任务产物。
 */
import { createReadStream } from 'node:fs';
import { promises as fsp } from 'node:fs';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import { resolveProjectId } from '@/lib/v2-project-param';
import { getJobOutput, ensureJobsLoaded } from '@/lib/video-edit/jobs';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string; jobId: string }> };

function contentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id, jobId } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;
  await ensureJobsLoaded();
  const found = getJobOutput(jobId);
  if (!found || found.job.projectId !== id) {
    return NextResponse.json({ error: '成片不存在或已过期' }, { status: 404 });
  }
  const stat = await fsp.stat(found.outputPath).catch(() => null);
  if (!stat?.isFile()) {
    return NextResponse.json({ error: '成片文件已被清理，请重新导出' }, { status: 404 });
  }
  const name = found.job.downloadName || 'omnicompare-对比视频.mp4';
  const stream = Readable.toWeb(createReadStream(found.outputPath)) as ReadableStream;
  return new NextResponse(stream, {
    status: 200,
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(stat.size),
      'Content-Disposition': contentDisposition(name),
      'Cache-Control': 'no-store',
    },
  });
}
