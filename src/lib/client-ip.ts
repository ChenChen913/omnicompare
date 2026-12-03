/**
 * 客户端 IP 解析（登录限流用）
 *
 * 背景：`X-Forwarded-For` / `X-Real-IP` 都是**客户端可以自己发的头**。
 * Next.js 只在请求没有 `x-forwarded-for` 时用 socket 地址补一个（`??=`），
 * 一旦客户端自带了该头，服务端拿到的就是伪造值 —— 直接取最左段会让限流被
 * 「每次换一个 XFF」轻易绕过（本项目历史缺陷）。
 *
 * 因此这里不猜，交给部署者显式声明信任边界：
 * - `OMNI_TRUST_PROXY=0`（默认）：不信任任何转发头，所有请求共用一个桶
 *   （单用户自托管场景更安全：伪造头换不出新桶）。
 * - `OMNI_TRUST_PROXY=1`：前面有 1 层反向代理，取 XFF **倒数第 1 段**
 *   （代理追加的真实对端地址；左侧条目全部忽略）。
 * - `OMNI_TRUST_PROXY=2`：Cloudflare/Nginx 这类两层链路，取倒数第 2 段。
 *
 * 取「从右往左第 N 段」而不是最左段，是因为 nginx 默认
 * `$proxy_add_x_forwarded_for` 会把客户端自带的 XFF 原样保留再追加对端地址：
 * 最左段一定是用户可控的，最右段才是最近一层代理真正看到的地址。
 */

export interface HeaderReader {
  get(name: string): string | null;
}

/** 解析 OMNI_TRUST_PROXY：空/0 = 不信任；true/是 = 1 层；数字 = 层数（上限 8） */
export function trustedProxyHops(raw: string | undefined | null): number {
  if (raw === undefined || raw === null) return 0;
  const text = raw.trim().toLowerCase();
  if (!text || text === '0' || text === 'false' || text === 'off' || text === 'no') return 0;
  if (text === 'true' || text === 'yes' || text === 'on') return 1;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(8, Math.floor(n));
}

/** 未信任代理时的共用键：所有请求同一个限流桶 */
export const UNTRUSTED_CLIENT_KEY = 'direct';

/**
 * 解析限流用的客户端标识。
 * @param headers 请求头读取器（NextRequest.headers 即可）
 * @param hops 信任的代理层数（见 trustedProxyHops）
 */
export function resolveClientIp(headers: HeaderReader, hops: number): string {
  if (hops <= 0) return UNTRUSTED_CLIENT_KEY;

  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const index = Math.max(0, parts.length - hops);
      return parts[index] || 'unknown';
    }
  }
  const realIp = headers.get('x-real-ip')?.trim();
  return realIp || 'unknown';
}
