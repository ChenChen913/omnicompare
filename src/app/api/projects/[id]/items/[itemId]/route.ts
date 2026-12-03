/**
 * 单条目 API（schema v2）
 * PATCH  /api/projects/[id]/items/[itemId]  { title?, aspectRatio?, order?, eval? }
 * DELETE /api/projects/[id]/items/[itemId]  删除条目并清理文件，其余条目紧凑重排
 */
import { NextRequest, NextResponse } from 'next/server';
import { deleteFile, readProject, withProjectLock, writeProject } from '@/lib/project-store';
import { resolveProjectId } from '@/lib/v2-project-param';
import { ASPECT_RATIOS, AspectRatio, TITLE_MAX } from '@/lib/types';
import { mergeEval, parseEvalPatch, type EvalPatch } from '@/lib/eval';
import { pruneConfig } from '@/lib/video-edit/project';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' } as const;

type Ctx = { params: Promise<{ id: string; itemId: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id, itemId } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;

  const body = (await req.json().catch(() => null)) as
    | { title?: unknown; aspectRatio?: unknown; order?: unknown; eval?: unknown }
    | null;
  if (!body) return NextResponse.json({ error: '请求体格式错误' }, { status: 400, headers: noStore });

  let evalPatch: EvalPatch | null = null;
  if (body.eval !== undefined) {
    const parsed = parseEvalPatch(body.eval);
    if ('error' in parsed) {
      return NextResponse.json({ error: parsed.error }, { status: 400, headers: noStore });
    }
    evalPatch = parsed.patch;
  }

  return withProjectLock(id, async () => {
    const project = await readProject(id);
    const item = project.items.find((it) => it.id === itemId);
    if (!item) return NextResponse.json({ error: '条目不存在' }, { status: 404, headers: noStore });

    if (typeof body.title === 'string') {
      item.title = body.title.trim().slice(0, TITLE_MAX);
      item.updatedAt = new Date().toISOString();
    }
    if (body.aspectRatio !== undefined) {
      if (body.aspectRatio === null) {
        item.aspectRatio = null;
        item.updatedAt = new Date().toISOString();
      } else if (
        typeof body.aspectRatio === 'string' &&
        (ASPECT_RATIOS as readonly string[]).includes(body.aspectRatio)
      ) {
        item.aspectRatio = body.aspectRatio as AspectRatio;
        item.updatedAt = new Date().toISOString();
      } else {
        return NextResponse.json({ error: '无效的比例值' }, { status: 400, headers: noStore });
      }
    }
    if (body.order !== undefined) {
      if (
        typeof body.order !== 'number' ||
        !Number.isInteger(body.order) ||
        body.order < 0 ||
        body.order >= project.items.length
      ) {
        return NextResponse.json({ error: '无效的排序位置' }, { status: 400, headers: noStore });
      }
      const others = project.items.filter((it) => it.id !== itemId);
      others.splice(body.order, 0, item);
      project.items = others.map((it, i) => (it.order === i ? it : { ...it, order: i }));
      /* 纯位置调整不刷新 updatedAt（重排是布局意图，不是内容修改） */
    }

    if (evalPatch) {
      const merged = mergeEval(item.eval, evalPatch);
      if (merged) item.eval = merged;
      else delete item.eval;
      item.updatedAt = new Date().toISOString();
    }

    project.updatedAt = new Date().toISOString();
    await writeProject(project);
    // 重排会以浅拷贝替换元素，回查最新引用，避免返回重排前的旧对象
    const updated = project.items.find((it) => it.id === itemId) ?? item;
    return NextResponse.json({ item: updated, items: project.items }, { headers: noStore });
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const { id, itemId } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;

  return withProjectLock(id, async () => {
    const project = await readProject(id);
    const index = project.items.findIndex((it) => it.id === itemId);
    if (index === -1) return NextResponse.json({ error: '条目不存在' }, { status: 404, headers: noStore });

    const [removed] = project.items.splice(index, 1);
    project.items = project.items.map((it, i) => (it.order === i ? it : { ...it, order: i }));
    // 视频被删除时同步清理剪辑配置里的引用，避免备份/旧客户端继续拿到死链
    if (project.edit) project.edit = pruneConfig(project, project.edit).config;
    project.updatedAt = new Date().toISOString();
    await writeProject(project);

    // 清单已落盘后再删文件：即便删除失败也不产生死链（下次写入自会校正）
    await deleteFile(id, removed.file.filename);
    // 卡片图标随条目一起清理（图标依附于内容）
    if (removed.icon?.filename) {
      await deleteFile(id, removed.icon.filename).catch(() => {});
    }
    return NextResponse.json({ items: project.items }, { headers: noStore });
  });
}
