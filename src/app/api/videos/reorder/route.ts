/**
 * 内容排序 API（拖拽排序，蓝图 §14；Step 8 起支持 ?project= 多项目）
 * PATCH /api/videos/reorder[?project=id]  { order: number[] }
 * - order 为「新位置 → 旧位置」的映射数组，长度必须等于当前内容条目数，
 *   且为 0..n-1 的一个排列（服务端严格校验）
 * - 服务端按 id 锚点重排 items.order（不重建条目），文件与标题跟随内容移动
 * - 与其它 v1 写路径共用清单互斥锁，杜绝并发丢更新
 */
import { NextRequest, NextResponse } from 'next/server';
import { applyReorder, readProject, withProjectLock, writeProject } from '@/lib/project-store';
import { readManifest } from '@/lib/video-store';
import { resolveProjectParam } from '@/lib/v1-project-param';

export const dynamic = 'force-dynamic';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400, headers: noStore });
}

export async function PATCH(req: NextRequest) {
  // 鉴权先于解析请求体（未登录不应触发 JSON 解析；评价顺序也统一为 401 优先）
  const p = await resolveProjectParam(req);
  if (p.error) return p.error;

  const body = (await req.json().catch(() => null)) as { order?: unknown } | null;
  if (!body || !Array.isArray(body.order)) {
    return badRequest('请求体需为 { order: number[] }');
  }
  const order = body.order;

  return withProjectLock(p.id, async () => {
    const project = await readProject(p.id);
    const items = project.items;

    // 严格排列校验：长度一致 + 元素为 0..n-1 的整数且互不重复
    if (order.length !== items.length) {
      return badRequest('排序数组长度与内容条目数不一致');
    }
    const seen = new Set<number>();
    for (const idx of order) {
      if (
        typeof idx !== 'number' ||
        !Number.isInteger(idx) ||
        idx < 0 ||
        idx >= items.length ||
        seen.has(idx)
      ) {
        return badRequest('排序数组必须是 0..n-1 的一个排列');
      }
      seen.add(idx);
    }
    if (items.length === 0) {
      // 空项目 + 空数组：无变化，直接返回当前视图
      return NextResponse.json(await readManifest(p.id), { headers: noStore });
    }

    // 按 id 锚点重排：id 全生命周期不变，order 决定矩阵位置（蓝图 §6）
    const orderedIds = order.map((i) => items[i].id);
    project.items = applyReorder(items, orderedIds);
    project.updatedAt = new Date().toISOString();
    await writeProject(project);

    // 重读返回：保证客户端视图与存储一致
    return NextResponse.json(await readManifest(p.id), { headers: noStore });
  });
}
