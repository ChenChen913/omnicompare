/**
 * 鉴权状态
 * GET /api/auth/status → { enabled, authenticated, contentTokenReady }
 *
 * 公开端点（不含任何业务数据）：登录页与顶栏「退出」徽标用它判断
 * 是否需要展示登录态，避免在未启用密码的实例上出现无意义入口。
 * 会话有效但缺少内容令牌时（例如从旧版本升级），这里补发一次并返回
 * contentTokenReady=false，前端会刷新一次以让媒体 URL 带上令牌。
 */
import { NextRequest, NextResponse } from 'next/server';
import {
  CONTENT_COOKIE,
  SESSION_COOKIE,
  contentCookieOptions,
  isAuthEnabled,
  issueContentToken,
  verifyContentToken,
  verifySessionToken,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

export async function GET(req: NextRequest) {
  const enabled = isAuthEnabled();
  const authenticated = !enabled || verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  const contentTokenReady =
    !enabled ||
    !authenticated ||
    verifyContentToken(req.cookies.get(CONTENT_COOKIE)?.value);

  const res = NextResponse.json(
    { enabled, authenticated, contentTokenReady },
    { headers: noStore },
  );

  if (enabled && authenticated && !contentTokenReady) {
    // 会话有效但内容令牌缺失/过期（例如从旧版本升级）：补发一次。
    res.cookies.set(CONTENT_COOKIE, issueContentToken(), contentCookieOptions(req));
  }

  return res;
}
