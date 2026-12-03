/**
 * 单用户访问控制（可选启用，零外部依赖）
 *
 * 定位：本项目是「单用户 / 自托管」工具，不做多用户权限系统。
 * 设置 `OMNI_ACCESS_PASSWORD` 后，页面与全部写接口都要求先登录；
 * 不设置时完全保持原行为（本地开发零摩擦）。
 *
 * 安全设计（不用前端登录页伪装鉴权）：
 * - 会话 Cookie：HttpOnly + SameSite=Lax + Path=/ + （HTTPS 时）Secure，30 天有效
 * - 令牌 = `v2.<签发秒>.<HMAC-SHA256(签发秒)>`
 * - 签名密钥同时混入**访问密码**与环境变量 `OMNI_SESSION_SECRET`：
 *   两者任一变化都会轮换密钥 → 全部旧会话与旧内容令牌立即失效。
 *   （历史缺陷：曾经「设置 Secret 后优先用它、忽略密码」，于是只改密码不踢会话。）
 * - 所有受保护接口在**服务端**校验（见 requireAuth 的调用点），前端隐藏按钮不算防护
 * - 登录失败限流：默认全局单桶；`OMNI_TRUST_PROXY` 显式声明代理层数后才按真实 IP 分桶
 *   （XFF/X-Real-IP 客户端可伪造，见 lib/client-ip.ts）
 * - SameSite=Lax 已阻断跨站携带 Cookie 的写请求；requireAuth 额外校验 Origin 作为纵深防御
 *
 * 未保护项（有意为之）：`/api/files/*` 与 `/api/bundles/*` 是内容文件的直链，
 * 文件名为随机 UUID（不可枚举）。为避免「项目受保护但文件直链裸奔」，
 * 启用鉴权后会同时下发一个 JS 可读的内容令牌：
 * - 文件 URL 追加 `?ct=`；资源包用路径前缀 `/_c/<token>/`，包内相对资源自动继承
 * - 令牌只用于读取内容，不能调用写接口；有效期与会话一致，改密码/改 Secret 即失效
 * - 沙箱 iframe 是不透明源、拿不到 Cookie，因此必须走 URL 令牌而不是依赖登录态
 * - 无状态设计边界：登出只清 Cookie，不吊销已复制的令牌；需要立即吊销请轮换密码/Secret
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { resolveClientIp, trustedProxyHops } from './client-ip';

export const SESSION_COOKIE = 'omnicompare_session';
/** 内容只读令牌：JS 需要读取它拼到文件/资源包 URL 上；不能用于任何写接口 */
export const CONTENT_COOKIE = 'omnicompare_content';
const SESSION_PREFIX = 'v2';
const CONTENT_PREFIX = 'c2';

/** 会话有效期（默认 30 天，可用 OMNI_SESSION_DAYS 覆盖，限制 1-365 天） */
function sessionMaxAgeSeconds(): number {
  const raw = Number(process.env.OMNI_SESSION_DAYS);
  const days = Number.isFinite(raw) && raw >= 1 && raw <= 365 ? Math.floor(raw) : 30;
  return days * 24 * 60 * 60;
}

/** 是否启用访问控制：只有显式设置非空密码才启用 */
export function isAuthEnabled(): boolean {
  return typeof process.env.OMNI_ACCESS_PASSWORD === 'string' && process.env.OMNI_ACCESS_PASSWORD.length > 0;
}

/** 密码是否过短（仅用于启动日志告警，不阻断启动，避免误把用户锁在门外） */
export function isWeakPassword(): boolean {
  const pw = process.env.OMNI_ACCESS_PASSWORD ?? '';
  return isAuthEnabled() && pw.length < 8;
}

function sha256(input: string): Buffer {
  return createHash('sha256').update(input, 'utf8').digest();
}

/** 常量时间字符串比较（长度不同也走固定路径，避免按字节提前返回） */
function safeEqual(a: string, b: string): boolean {
  const ha = sha256(a);
  const hb = sha256(b);
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/** 校验用户输入的访问密码（常量时间） */
export function verifyPassword(input: unknown): boolean {
  if (typeof input !== 'string' || input.length === 0) return false;
  const expected = process.env.OMNI_ACCESS_PASSWORD ?? '';
  if (!expected) return false;
  return safeEqual(input, expected);
}

/**
 * 会话签名密钥：**同时**混入访问密码与 OMNI_SESSION_SECRET。
 *
 * 为什么不是「Secret 优先、否则用密码」：那样一旦设置了 Secret，改密码就不再
 * 影响签名，旧会话（以及内容令牌）会一直有效，与「改密码 = 全部下线」的承诺相反。
 * 把两者都作为密钥材料，任一变化都会轮换密钥，语义单一、可预测：
 *   - 只改密码 → 旧会话与内容令牌全部失效
 *   - 只改 Secret → 同上（用于不想改密码时强制下线）
 * 令牌版本号随之从 v1 升到 v2：升级后所有旧会话需要重新登录一次。
 */
function sessionKey(): Buffer {
  const secret = process.env.OMNI_SESSION_SECRET ?? '';
  const password = process.env.OMNI_ACCESS_PASSWORD ?? '';
  return sha256(`omnicompare-session-v2:secret=${secret}:password=${password}`);
}

function sign(payload: string): string {
  return createHmac('sha256', sessionKey()).update(payload, 'utf8').digest('base64url');
}

/** 签发会话令牌（仅登录成功后调用） */
export function issueSessionToken(now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const payload = `${SESSION_PREFIX}.${iat}`;
  return `${payload}.${sign(payload)}`;
}

/** 校验令牌：格式、签名、有效期；任何异常一律视为未登录 */
export function verifySessionToken(token: string | undefined | null, now = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_PREFIX) return false;
  const [, iatRaw, sig] = parts;
  if (!/^\d{1,12}$/.test(iatRaw)) return false;
  const expected = sign(`${SESSION_PREFIX}.${iatRaw}`);
  if (!safeEqual(sig, expected)) return false;
  const iat = Number(iatRaw) * 1000;
  const age = now - iat;
  // 允许 5 分钟时钟漂移（未来时间不合法）
  if (!Number.isFinite(age) || age < -5 * 60 * 1000) return false;
  return age <= sessionMaxAgeSeconds() * 1000;
}

/** Cookie 选项：HTTPS 下加 Secure；HttpOnly 防 XSS 读取；SameSite=Lax 阻断跨站写请求 */
export function sessionCookieOptions(req?: NextRequest) {
  const proto =
    req?.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ??
    req?.nextUrl.protocol.replace(':', '') ??
    '';
  return {
    httpOnly: true as const,
    sameSite: 'lax' as const,
    secure: proto === 'https',
    path: '/',
    maxAge: sessionMaxAgeSeconds(),
  };
}

/** 签发内容只读令牌；有效期与会话一致，密码/Secret 变化后自动失效 */
export function issueContentToken(now = Date.now()): string {
  const exp = Math.floor(now / 1000) + sessionMaxAgeSeconds();
  const payload = `${CONTENT_PREFIX}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

/** 校验内容令牌：格式、签名、过期时间；只授予读取内容的权限 */
export function verifyContentToken(token: string | undefined | null, now = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== CONTENT_PREFIX) return false;
  const [, expRaw, sig] = parts;
  if (!/^\d{1,12}$/.test(expRaw)) return false;
  const expected = sign(`${CONTENT_PREFIX}.${expRaw}`);
  if (!safeEqual(sig, expected)) return false;
  const exp = Number(expRaw) * 1000;
  return Number.isFinite(exp) && exp > now;
}

/** 当前请求是否持有有效会话（用于文件/资源包路由的 Cookie 兜底） */
export function hasValidSession(req: NextRequest): boolean {
  return verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
}

/** 内容令牌 Cookie：必须允许前端 JS 读取，才能拼到媒体 URL 上 */
export function contentCookieOptions(req?: NextRequest) {
  return {
    ...sessionCookieOptions(req),
    httpOnly: false as const,
  };
}

const THROTTLE_KEY = '__omnicompareLoginAttempts';
type Attempt = { count: number; resetAt: number };
const globalRef = globalThis as typeof globalThis & { [THROTTLE_KEY]?: Map<string, Attempt> };
const attempts: Map<string, Attempt> = globalRef[THROTTLE_KEY] ?? new Map<string, Attempt>();
globalRef[THROTTLE_KEY] = attempts;

const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

/**
 * 限流用的客户端键。
 *
 * XFF / X-Real-IP 客户端可随意伪造，只有部署者显式声明 `OMNI_TRUST_PROXY`
 * （信任几层代理）后才按真实 IP 分桶；否则所有请求共用一个桶。
 * 详见 lib/client-ip.ts 的说明。
 */
function clientIp(req: NextRequest): string {
  return resolveClientIp(req.headers, trustedProxyHops(process.env.OMNI_TRUST_PROXY));
}

/** 记录一次失败；返回还需等待的秒数（0 = 尚未封顶） */
export function recordLoginFailure(req: NextRequest, now = Date.now()): number {
  const ip = clientIp(req);
  const cur = attempts.get(ip);
  const entry = !cur || cur.resetAt <= now ? { count: 1, resetAt: now + WINDOW_MS } : { ...cur, count: cur.count + 1 };
  attempts.set(ip, entry);
  // 顺手清理过期条目，防止 Map 无界增长
  if (attempts.size > 1000) {
    for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k);
  }
  if (entry.count < MAX_ATTEMPTS) return 0;
  return Math.ceil((entry.resetAt - now) / 1000);
}

/** 当前 IP 是否已被限流（登录前检查） */
export function loginBlockedSeconds(req: NextRequest, now = Date.now()): number {
  const entry = attempts.get(clientIp(req));
  if (!entry || entry.resetAt <= now) return 0;
  if (entry.count < MAX_ATTEMPTS) return 0;
  return Math.ceil((entry.resetAt - now) / 1000);
}

export function clearLoginFailures(req: NextRequest): void {
  attempts.delete(clientIp(req));
}

/* ============================== 路由侧守卫 ============================== */

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  // 没有 Origin 的请求（curl / 服务端调用 / 同源表单旧浏览器）不因此拒绝：
  // 跨站写请求本就因 SameSite=Lax 拿不到 Cookie，此处只做纵深防御。
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() ?? req.headers.get('host');
    return !!host && originHost === host;
  } catch {
    return false;
  }
}

/**
 * 受保护接口的统一入口：未启用鉴权直接放行；启用时校验会话与同源。
 * 返回非 null 表示应当立即以此响应结束请求。
 */
export async function requireAuth(req?: NextRequest): Promise<NextResponse | null> {
  if (!isAuthEnabled()) return null;

  if (req && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !sameOrigin(req)) {
    return NextResponse.json({ error: '跨站请求被拒绝' }, { status: 403, headers: noStore });
  }

  const token = req ? req.cookies.get(SESSION_COOKIE)?.value : (await cookies()).get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json(
      { error: '未登录或登录已过期，请重新登录' },
      { status: 401, headers: noStore },
    );
  }
  return null;
}
