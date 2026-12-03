'use client';

import { useState } from 'react';
import { Loader2, LockKeyhole } from 'lucide-react';

/** 登录表单：失败时就地显示服务端错误，成功后整页跳转（刷新服务端渲染的鉴权状态） */
export function LoginForm({ next }: { next: string }) {
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || !password) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error ?? '登录失败，请重试');
        return;
      }
      // 用 replace 避免登录页留在历史里；整页跳转保证服务端重新判定
      window.location.replace(next || '/');
    } catch {
      setError('网络异常，请检查连接后重试');
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-2xl border border-border bg-card p-5 shadow-lg shadow-black/10"
    >
      <label htmlFor="access-password" className="mb-1.5 block text-[12px] font-medium text-muted-foreground">
        访问密码
      </label>
      <div className="relative">
        <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" aria-hidden />
        <input
          id="access-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          maxLength={512}
          placeholder="输入部署时设置的密码"
          className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
        />
      </div>
      {error && (
        <p role="alert" className="mt-2.5 text-[12px] leading-relaxed text-destructive">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending || !password}
        className="mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {pending ? '正在验证…' : '进入工作台'}
      </button>
    </form>
  );
}
