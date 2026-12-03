/**
 * zip 资源包静态服务（第二阶段 Step B）
 * GET /api/bundles/[name]/[...path]   name = 包目录名（[uuid].html），path = 包内相对路径
 * GET /api/bundles/[name]             等价于 path = index.html（包入口）
 *
 * 安全（延续 BLUEPRINT §11）：
 * - 包目录名经 isSafeFilename 白名单校验（uuid.html 形态），跨项目解析
 * - 包内路径逐段拒绝 .. / 空段，解析结果必须落在包目录内（防路径穿越）
 * - .html/.htm 响应强制 CSP sandbox + nosniff + no-store（与单文件 HTML 同级防护）；
 *   其余资产 nosniff + 不可变缓存（包内容随条目替换整体更换，目录名即版本）
 */
import { NextRequest, NextResponse } from 'next/server';
import { promises as fsp, createReadStream } from 'fs';
import path from 'path';
import { resolveBundleDir } from '@/lib/project-store';
import { mimeFromExt } from '@/lib/types';
import { injectHtmlControl } from '@/lib/html-control';
import { hasValidSession, isAuthEnabled, verifyContentToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

type Ctx = { params: Promise<{ name: string; path?: string[] }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const { name, path: rawSegments } = await params;

  // 鉴权：包内相对资源会继承路径前缀，所以内容令牌放在 `/_c/<token>/` 段里；
  // 兼容旧的直接路径（会话 Cookie 或 ?ct= 令牌仍可用），但沙箱 iframe 主要走路径令牌。
  // 先鉴权再查包目录，避免未授权用户通过 404/401 差异探测某个资源包是否存在。
  let segments = rawSegments && rawSegments.length > 0 ? [...rawSegments] : ['index.html'];
  let pathToken: string | null = null;
  if (segments[0] === '_c' && segments.length >= 2) {
    pathToken = segments[1];
    segments = segments.slice(2);
    if (segments.length === 0) segments = ['index.html'];
  }
  if (isAuthEnabled()) {
    const token = pathToken ?? req.nextUrl.searchParams.get('ct');
    if (!verifyContentToken(token) && !hasValidSession(req)) {
      return NextResponse.json(
        { error: '未登录或内容链接已过期' },
        { status: 401, headers: noStore },
      );
    }
  }

  const dir = await resolveBundleDir(name);
  if (!dir) {
    return NextResponse.json({ error: '资源包不存在' }, { status: 404, headers: noStore });
  }

  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('\0')) {
      return NextResponse.json({ error: '非法的资源路径' }, { status: 400, headers: noStore });
    }
  }
  const target = path.resolve(dir, ...segments);
  if (target !== dir && !target.startsWith(dir + path.sep)) {
    return NextResponse.json({ error: '非法的资源路径' }, { status: 400, headers: noStore });
  }

  let stat;
  try {
    stat = await fsp.stat(target);
  } catch {
    return NextResponse.json({ error: '资源不存在' }, { status: 404, headers: noStore });
  }
  if (!stat.isFile()) {
    return NextResponse.json({ error: '资源不存在' }, { status: 404, headers: noStore });
  }
  const size = stat.size;

  const ext = path.extname(target).toLowerCase();
  const isHtmlEntry = ext === '.html' || ext === '.htm';
  // SVG 与 HTML 同级处理：SVG 可内嵌 <script>，直接作为顶层文档打开会在本站源下执行脚本。
  // /api/files/[name] 已对 .svg 强制沙箱，这里必须一致（历史遗漏点），
  // 否则 zip 包内的 .svg 就是一条绕过 sandbox 的存储型 XSS 通道。
  const isSvg = ext === '.svg';
  const sandboxed = isHtmlEntry || isSvg;

  const headers: Record<string, string> = sandboxed
    ? {
        'Content-Type': isSvg ? 'image/svg+xml' : 'text/html; charset=utf-8',
        'Content-Security-Policy': 'sandbox allow-scripts',
        'Content-Disposition': `inline; filename="${isSvg ? 'sandbox.svg' : 'sandbox.html'}"`,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      }
    : {
        'Content-Type': mimeFromExt(path.basename(target)),
        'X-Content-Type-Options': 'nosniff',
        // 内容 URL 里带只读令牌（路径段 `_c/<token>` 或 `?ct=`），
        // 禁止把完整 URL 作为 Referer 泄露给第三方。
        'Referrer-Policy': 'no-referrer',
        // 启用鉴权后走私有缓存，避免带令牌的资源被共享代理缓存。
        'Cache-Control': isAuthEnabled()
          ? 'private, max-age=3600'
          : 'public, max-age=31536000, immutable',
        // 沙箱 iframe 是 opaque origin：包内 fetch/XHR 到本站算跨源，
        // 没有 ACAO，JSON/GLTF/贴图等资产读不到。
        'Access-Control-Allow-Origin': '*',
      };

  // 包的 HTML 入口：注入播放控制运行时（其余资产原样流式返回）
  if (isHtmlEntry) {
    const raw = await fsp.readFile(target);
    const injected = injectHtmlControl(raw);
    return new NextResponse(injected as unknown as BodyInit, {
      status: 200,
      headers: { ...headers, 'Content-Length': String(injected.length) },
    });
  }

  // 包内资产为页面级小文件（html/css/js/img/字体），整文件响应即可；视频级大文件仍走 /api/files/
  const stream = createReadStream(target);
  return new NextResponse(stream as unknown as ReadableStream, {
    status: 200,
    headers: { ...headers, 'Content-Length': String(size) },
  });
}
