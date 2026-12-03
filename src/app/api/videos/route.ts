/**
 * 视频墙清单 API（v1 视图，Step 8 起支持 ?project= 多项目）
 * GET    /api/videos[?project=id]        获取清单（count / layout / slots / settings）
 * PATCH  /api/videos[?project=id]        更新某位置 { slot, title?, aspectRatio?, eval? }（至少一项；
 *                           aspectRatio 为单卡比例覆盖，null = 恢复跟随全局，蓝图 §13；
 *                           eval 为人工评测信息，字段级合并，null 字段 = 清除）
 * DELETE /api/videos?slot=n[&project=id]  移除某位置的内容（连同文件）
 * DELETE /api/videos?all=1[&project=id]   清空全部内容（保留数量与矩阵设置）
 *
 * 文件删除顺序铁律：一律「先写清单、后删文件」。清单写入层（writeManifest）会对比
 * 新旧条目的文件引用差集做集中清理，任何写路径都不会留下磁盘孤儿；
 * 反过来先删文件再写清单，一旦写清单失败就会留下引用已删文件的死链卡片。
 */
import { NextRequest, NextResponse } from 'next/server';
import { readManifest, writeManifest, withManifestLock } from '@/lib/video-store';
import { resolveProjectParam } from '@/lib/v1-project-param';
import { deleteFile } from '@/lib/project-store';
import { applyAutoIcon } from '@/lib/model-icon-store';
import { ASPECT_RATIOS, AspectRatio, FileMeta, TITLE_MAX } from '@/lib/types';
import { mergeEval, parseEvalPatch, type EvalPatch } from '@/lib/eval';
import { routeError } from '@/lib/api-error';

export const dynamic = 'force-dynamic';

/** 统一 JSON 响应头：显式声明 charset，避免客户端按本地编码猜测导致中文乱码 */
const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400, headers: noStore });
}

export async function GET(req: NextRequest) {
  const p = await resolveProjectParam(req);
  if (p.error) return p.error;
  try {
    const manifest = await readManifest(p.id);
    return NextResponse.json(manifest, { headers: noStore });
  } catch (err) {
    return routeError(err);
  }
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { slot?: unknown; title?: unknown; aspectRatio?: unknown; eval?: unknown }
    | null;
  if (!body) return badRequest('请求体格式错误');
  if (body.title === undefined && body.aspectRatio === undefined && body.eval === undefined) {
    return badRequest('至少提供 title、aspectRatio 或 eval 之一');
  }

  // 评测信息：严格校验后合并（null 字段 = 清除该字段；未知字段忽略）
  let evalPatch: EvalPatch | null = null;
  if (body.eval !== undefined) {
    const parsed = parseEvalPatch(body.eval);
    if ('error' in parsed) return badRequest(parsed.error);
    evalPatch = parsed.patch;
  }

  // 单卡比例覆盖：null = 恢复跟随全局；否则必须为合法比例选项
  let aspect: AspectRatio | null | undefined;
  if (body.aspectRatio !== undefined) {
    if (body.aspectRatio === null) {
      aspect = null;
    } else if (
      typeof body.aspectRatio === 'string' &&
      (ASPECT_RATIOS as readonly string[]).includes(body.aspectRatio)
    ) {
      aspect = body.aspectRatio as AspectRatio;
    } else {
      return badRequest(`比例取值需为 ${ASPECT_RATIOS.join(' / ')} 或 null`);
    }
  }

  const title = body.title;
  if (title !== undefined && typeof title !== 'string') return badRequest('标题格式错误');

  const p = await resolveProjectParam(req);
  if (p.error) return p.error;

  return withManifestLock(p.id, async () => {
    const manifest = await readManifest(p.id);
    const slot = body.slot;
    if (
      typeof slot !== 'number' ||
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot >= manifest.count
    ) {
      return badRequest('无效的视频位置');
    }

    let newIcon: FileMeta | null = null;
    if (typeof title === 'string') {
      manifest.slots[slot].title = title.trim().slice(0, TITLE_MAX);
      // 标题写好就把对应模型图标填上（手动上传/手动移除过的槽位不动；自动图会跟着换模型）
      newIcon = await applyAutoIcon(p.id, manifest.slots[slot]);
    }
    if (aspect !== undefined) {
      manifest.slots[slot].aspectRatio = aspect;
    }
    if (evalPatch) {
      const target = manifest.slots[slot];
      if (!target.video && !target.html && !target.image) {
        return badRequest('该位置还没有内容，无法记录评测信息');
      }
      const merged = mergeEval(target.eval ?? undefined, evalPatch);
      // 合并后为空 → 显式 null 清除（undefined 会被写路径理解为「未携带，保留原值」）
      target.eval = merged ?? null;
    }
    try {
      await writeManifest(manifest, p.id);
    } catch (err) {
      // 清单没写成：新落盘的图标文件没人引用，立刻删掉，避免磁盘孤儿
      if (newIcon) await deleteFile(p.id, newIcon.filename).catch(() => {});
      throw err;
    }
    // 重读返回：写入层会做紧凑序重排（v2 不变量），保证客户端视图与存储一致
    return NextResponse.json(await readManifest(p.id), { headers: noStore });
  });
}

export async function DELETE(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const p = await resolveProjectParam(req);
  if (p.error) return p.error;

  return withManifestLock(p.id, async () => {
    const manifest = await readManifest(p.id);

    if (searchParams.get('all') === '1') {
      // 整槽归一化（同时清除 kind/html/image 等扩展字段）：全部条目下线，
      // 内容文件由 writeManifest 的集中孤儿清理统一删除（含 v1 视图看不见的 HTML/包目录）
      const cleared = {
        ...manifest,
        slots: manifest.slots.map((s) => ({ index: s.index, title: '', video: null })),
      };
      await writeManifest(cleared, p.id, { allowTruncate: true });
      return NextResponse.json(await readManifest(p.id), { headers: noStore });
    }

    // 严格校验 slot 字符串形态：Number(null) === 0 会把缺失参数静默当成位置 0，
    // Number('') === 0 同理——两者都会误删第一个位置的内容（与 upload 路由同一防御）
    const slotRaw = searchParams.get('slot');
    if (slotRaw === null || !/^\d{1,2}$/.test(slotRaw)) {
      return badRequest('缺少或无效的视频位置');
    }
    const slot = Number(slotRaw);
    if (slot >= manifest.count) {
      return badRequest('无效的视频位置');
    }

    // 整槽归一化；被移除条目的文件由 writeManifest 集中清理（先清单后文件）
    manifest.slots[slot] = { index: slot, title: '', video: null };
    await writeManifest(manifest, p.id);
    return NextResponse.json(await readManifest(p.id), { headers: noStore });
  });
}
