'use client';

/**
 * 顶栏鉴权徽标：仅在服务端启用了 OMNI_ACCESS_PASSWORD 时显示「退出」；
 * 未启用时完全不占位（保持原有单机使用体验）。
 *
 * 每 5 分钟探测一次会话：会话过期/被服务端下线后自动回到登录页，
 * 避免用户继续在一个所有请求都 401 的界面上操作。
 */
import { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';

const POLL_MS = 5 * 60 * 1000;
const CONTENT_RELOAD_KEY = 'omnicompare-content-reload';

export function AuthBadge() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const res = await fetch('/api/auth/status', { cache: 'no-store' });
        const data = (await res.json().catch(() => null)) as {
          enabled?: boolean;
          authenticated?: boolean;
          contentTokenReady?: boolean;
        } | null;
        if (cancelled || !data) return;
        setEnabled(!!data.enabled);
        if (data.enabled && data.authenticated === false) {
          window.location.replace('/login');
          return;
        }
        // 旧会话升级后可能还没有内容令牌：服务端刚补发了 Cookie，刷新一次让媒体 URL 带上它。
        if (data.enabled && data.authenticated && data.contentTokenReady === false) {
          try {
            if (!sessionStorage.getItem(CONTENT_RELOAD_KEY)) {
              sessionStorage.setItem(CONTENT_RELOAD_KEY, '1');
              window.location.reload();
              return;
            }
          } catch {
            /* 隐私模式禁用 sessionStorage 时最多刷新一次，不循环 */
          }
        } else {
          try {
            sessionStorage.removeItem(CONTENT_RELOAD_KEY);
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* 网络抖动不打扰用户，下次轮询再试 */
      }
    }
    void check();
    const timer = setInterval(check, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (!enabled) return null;

  async function logout() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      // 无论接口结果如何都回登录页：Cookie 若没清掉，登录页会立刻把用户送回首页，
      // 反而暴露出真实状态，比停在半登录界面更安全。
      window.location.replace('/login');
    }
  }

  return (
    <button
      type="button"
      onClick={logout}
      disabled={busy}
      title="退出登录"
      aria-label="退出登录"
      className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50"
    >
      <LogOut className="h-[18px] w-[18px]" aria-hidden />
    </button>
  );
}
