/**
 * 鉴权状态
 * GET /api/auth/status → { enabled, authenticated }
 *
 * 公开端点（不含任何业务数据）：登录页与顶栏「退出」徽标用它判断
 * 是否需要展示登录态，避免在未启用密码的实例上出现无意义入口。
 */
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, isAuthEnabled, verifySessionToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

export async function GET(req: NextRequest) {
  const enabled = isAuthEnabled();
  const authenticated = !enabled || verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  return NextResponse.json({ enabled, authenticated }, { headers: noStore });
}
