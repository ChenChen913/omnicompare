/**
 * 剪辑导出 API
 * POST /api/projects/[id]/edit/export  创建导出任务（单并发队列）
 * GET  /api/projects/[id]/edit/export  列出本项目最近的导出任务（含服务重启后恢复的已完成任务）
 */
import { NextRequest, NextResponse } from 'next/server';
import { readProject } from '@/lib/project-store';
import { resolveProjectId } from '@/lib/v2-project-param';
import { validateOutputRequest } from '@/lib/video-edit/normalize';
import { checkMediaTools, EditError } from '@/lib/video-edit/ffmpeg';
import { createExportJob, ensureJobsLoaded, listJobs } from '@/lib/video-edit/jobs';
import type { EditConfig } from '@/lib/video-edit/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 3600;

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;
  await ensureJobsLoaded();
  return NextResponse.json({ jobs: listJobs(id) }, { headers: noStore });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: '请求体格式错误' }, { status: 400, headers: noStore });
  const raw = body.config ?? body;
  const outputError = validateOutputRequest((raw as Record<string, unknown>).output);
  if (outputError) return NextResponse.json({ error: outputError }, { status: 400, headers: noStore });

  const project = await readProject(id).catch(() => null);
  if (!project) return NextResponse.json({ error: '项目不存在' }, { status: 404, headers: noStore });
  try {
    await checkMediaTools();
    const job = await createExportJob(id, raw as EditConfig);
    return NextResponse.json({ job }, { status: 202, headers: noStore });
  } catch (err) {
    const e = err instanceof EditError ? err : null;
    const status = e?.code === 'export_running' ? 409 : e?.code === 'queue_full' ? 429 : 400;
    return NextResponse.json(
      { error: e?.message || (err instanceof Error ? err.message : '创建导出任务失败') },
      { status, headers: noStore },
    );
  }
}
