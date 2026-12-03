/**
 * 退出登录
 * POST /api/auth/logout → 清除会话 Cookie（无论鉴权是否启用都返回 ok）
 *
 * 鉴权状态查询见 /api/auth/status。
 */
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  // maxAge: 0 删除同名 Cookie；path 必须与下发时一致
  res.cookies.set(SESSION_COOKIE, '', { ...sessionCookieOptions(req), maxAge: 0 });
  return res;
}
