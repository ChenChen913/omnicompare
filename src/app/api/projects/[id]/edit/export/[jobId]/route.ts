/**
 * 导出任务状态 / 取消
 * GET    /api/projects/[id]/edit/export/[jobId]
 * DELETE /api/projects/[id]/edit/export/[jobId]  取消等待中/处理中任务
 */
import { NextRequest, NextResponse } from 'next/server';
import { resolveProjectId } from '@/lib/v2-project-param';
import { cancelJob, ensureJobsLoaded, getJob } from '@/lib/video-edit/jobs';

export const dynamic = 'force-dynamic';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

type Ctx = { params: Promise<{ id: string; jobId: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id, jobId } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;
  await ensureJobsLoaded();
  const job = getJob(jobId);
  if (!job || job.projectId !== id) {
    return NextResponse.json({ error: '任务不存在' }, { status: 404, headers: noStore });
  }
  return NextResponse.json({ job }, { headers: noStore });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const { id, jobId } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;
  await ensureJobsLoaded();
  const job = getJob(jobId);
  if (!job || job.projectId !== id) {
    return NextResponse.json({ error: '任务不存在' }, { status: 404, headers: noStore });
  }
  const cancelled = cancelJob(jobId);
  return NextResponse.json({ job: cancelled }, { headers: noStore });
}
