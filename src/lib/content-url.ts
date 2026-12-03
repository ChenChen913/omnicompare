'use client';

/**
 * 内容 URL 构造器（客户端）
 *
 * 启用访问密码后，服务端会下发一个 JS 可读的只读内容令牌（omnicompare_content）。
 * 媒体/资源包 URL 必须带上它，否则沙箱 iframe 或不带 Cookie 的请求会被 401。
 * 未启用鉴权（没有令牌）时输出与旧版完全一致。
 */
const CONTENT_COOKIE = 'omnicompare_content';

export function getContentToken(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${CONTENT_COOKIE}=([^;]*)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** 单文件（视频/图片/图标/BGM/单文件 HTML） */
export function fileUrl(filename: string): string {
  const base = `/api/files/${encodeURIComponent(filename)}`;
  const token = getContentToken();
  return token ? `${base}?ct=${encodeURIComponent(token)}` : base;
}

/** zip 资源包入口；令牌放在路径段里，包内相对资源自动继承 */
export function bundleUrl(filename: string): string {
  const base = `/api/bundles/${encodeURIComponent(filename)}`;
  const token = getContentToken();
  return token
    ? `${base}/_c/${encodeURIComponent(token)}/index.html`
    : `${base}/index.html`;
}
