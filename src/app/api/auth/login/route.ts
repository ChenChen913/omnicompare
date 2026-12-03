/**
 * 登录 API（仅在 OMNI_ACCESS_PASSWORD 设置后生效）
 * POST /api/auth/login   JSON: { password } → 校验通过则下发会话 Cookie
 *
 * 失败限流：同一 IP 10 分钟内 8 次失败后返回 429（含 retryAfter 秒数）。
 */
import { NextRequest, NextResponse } from 'next/server';
import {
  CONTENT_COOKIE,
  SESSION_COOKIE,
  clearLoginFailures,
  contentCookieOptions,
  isAuthEnabled,
  issueContentToken,
  issueSessionToken,
  loginBlockedSeconds,
  recordLoginFailure,
  sessionCookieOptions,
  verifyPassword,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

export async function POST(req: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      { error: '服务端未设置 OMNI_ACCESS_PASSWORD，无需登录' },
      { status: 400, headers: noStore },
    );
  }

  const blocked = loginBlockedSeconds(req);
  if (blocked > 0) {
    return NextResponse.json(
      { error: `尝试次数过多，请 ${Math.ceil(blocked / 60)} 分钟后再试` },
      { status: 429, headers: { ...noStore, 'Retry-After': String(blocked) } },
    );
  }

  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  if (!body || typeof body.password !== 'string' || body.password.length === 0) {
    return NextResponse.json({ error: '请输入访问密码' }, { status: 400, headers: noStore });
  }
  if (body.password.length > 512) {
    return NextResponse.json({ error: '密码过长' }, { status: 400, headers: noStore });
  }

  if (!verifyPassword(body.password)) {
    const retry = recordLoginFailure(req);
    if (retry > 0) {
      return NextResponse.json(
        { error: `尝试次数过多，请 ${Math.ceil(retry / 60)} 分钟后再试` },
        { status: 429, headers: { ...noStore, 'Retry-After': String(retry) } },
      );
    }
    return NextResponse.json({ error: '访问密码不正确' }, { status: 401, headers: noStore });
  }

  clearLoginFailures(req);
  const res = NextResponse.json({ ok: true }, { headers: noStore });
  res.cookies.set(SESSION_COOKIE, issueSessionToken(), sessionCookieOptions(req));
  res.cookies.set(CONTENT_COOKIE, issueContentToken(), contentCookieOptions(req));
  return res;
}
