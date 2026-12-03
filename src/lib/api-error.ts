/**
 * 路由异常 → JSON 响应。
 *
 * 为什么需要：清单损坏时 readProject 会抛 ManifestCorruptError（拒绝静默覆盖），
 * 若不在路由层接住，Next 会返回一页 HTML 500，前端只能显示「请求失败」，
 * 用户看不到「哪份文件坏了、数据没被改动」这个关键信息。
 */
import { NextResponse } from 'next/server';
import { ManifestCorruptError } from './project-store';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

export function routeError(err: unknown): NextResponse {
  if (err instanceof ManifestCorruptError) {
    return NextResponse.json(
      {
        error: `${err.message}。为避免覆盖，本次读写已中止；请检查该文件或从备份恢复。`,
        code: 'MANIFEST_CORRUPT',
        file: err.file,
      },
      { status: 500, headers: noStore },
    );
  }
  console.error('[api] 未处理的异常', err);
  return NextResponse.json({ error: '服务器内部错误，请稍后重试' }, { status: 500, headers: noStore });
}
