/**
 * 访问密码登录页（仅在启用 OMNI_ACCESS_PASSWORD 时有意义）
 * - 已登录直接回首页；未启用鉴权也直接回首页
 * - 表单提交走 POST /api/auth/login，成功后跳回 ?next=（仅接受站内路径）
 */
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, isAuthEnabled, verifySessionToken } from '@/lib/auth';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const enabled = isAuthEnabled();
  if (!enabled) redirect('/');

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (verifySessionToken(token)) redirect('/');

  const { next } = await searchParams;
  // 只接受站内绝对路径：用 URL 解析并核对 origin，挡住 `//evil.com`、`/\evil.com`
  // 这类协议相对跳转（仅 startsWith('/') 不足以判断）。
  const safeNext = (() => {
    if (typeof next !== 'string' || next.length === 0 || next.length > 2000) return '/';
    try {
      const parsed = new URL(next, 'http://omnicompare.local');
      if (parsed.origin !== 'http://omnicompare.local') return '/';
      // 反斜杠会被 WHATWG URL 归一成斜杠，`/\evil.com` 可能得到 `//evil.com`；
      // 作为 location 使用时仍会被浏览器当成协议相对地址，必须再挡一层。
      if (parsed.pathname.startsWith('//')) return '/';
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return '/';
    }
  })();

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5 py-10 text-foreground">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <img src="/logo.svg" alt="" className="h-8 w-8 rounded-lg" />
          <div>
            <p className="text-sm font-semibold leading-tight">OmniCompare</p>
            <p className="text-[11px] text-muted-foreground">灵动对比 · 受保护的实例</p>
          </div>
        </div>
        <LoginForm next={safeNext} />
        <p className="mt-5 text-center text-[11px] leading-relaxed text-muted-foreground/70">
          访问密码由部署者在环境变量 <code className="rounded bg-muted px-1 py-0.5">OMNI_ACCESS_PASSWORD</code> 中设置
        </p>
      </div>
    </main>
  );
}
