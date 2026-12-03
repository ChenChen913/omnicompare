/**
 * 文件流式服务（支持 HTTP Range 分段请求，保证进度条拖动与 iOS Safari 兼容）
 * GET /api/files/[name]
 *
 * schema v2：文件按项目存放 data/projects/[id]/files/，此路由按文件名跨项目解析
 * （文件名为 uuid 全局唯一）；v1 遗留目录与迁移备份目录作兜底。
 * 安全（BLUEPRINT §11）：.html 响应强制 CSP sandbox + nosniff + no-store，
 * 防止用户上传页面在主域上下文执行脚本或读取主站数据。
 */
import { NextRequest, NextResponse } from 'next/server';
import { promises as fsp, createReadStream } from 'fs';
import { Readable } from 'stream';
import { resolveFileAnyProject } from '@/lib/project-store';
import { mimeFromExt } from '@/lib/types';
import { injectHtmlControl } from '@/lib/html-control';
import { hasValidSession, isAuthEnabled, verifyContentToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Range {
  start: number;
  end: number;
}

/** 解析 Range 头（bytes=start-end / bytes=start- / bytes=-suffix）；'invalid' 表示需要返回 416 */
function parseRange(header: string, size: number): Range | 'invalid' {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return 'invalid';
  const [, startStr, endStr] = match;
  if (startStr === '' && endStr === '') return 'invalid';

  if (startStr === '') {
    // 后缀形式 bytes=-N：取末尾 N 字节
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) return 'invalid';
    if (suffix >= size) return { start: 0, end: size - 1 };
    return { start: size - suffix, end: size - 1 };
  }

  const start = Number(startStr);
  if (!Number.isInteger(start) || start >= size) return 'invalid';
  const end = endStr === '' ? size - 1 : Math.min(Number(endStr), size - 1);
  if (end < start) return 'invalid';
  return { start, end };
}

function toWebStream(nodeStream: ReturnType<typeof createReadStream>): ReadableStream {
  return Readable.toWeb(nodeStream) as unknown as ReadableStream;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;

  // 启用鉴权时：会话 Cookie 或 URL 内容令牌（?ct=）任一有效即可读。
  // 媒体标签会自带同源 Cookie；沙箱 iframe / 跨源 fetch 依赖 URL 令牌。
  if (isAuthEnabled()) {
    const token = req.nextUrl.searchParams.get('ct');
    if (!verifyContentToken(token) && !hasValidSession(req)) {
      return NextResponse.json(
        { error: '未登录或内容链接已过期' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
    }
  }

  const resolved = await resolveFileAnyProject(name);
  if (!resolved) {
    return NextResponse.json({ error: '文件不存在' }, { status: 404 });
  }

  let stat;
  try {
    stat = await fsp.stat(resolved.absolutePath);
  } catch {
    return NextResponse.json({ error: '文件不存在' }, { status: 404 });
  }
  const size = stat.size;

  // HTML / SVG：一律走沙箱安全响应头（即使嵌入 iframe/img 也维持最小权限），且禁止缓存。
  // SVG 可内嵌脚本，直接在主域打开会执行；CSP sandbox 使其降级为不透明源、脚本不运行
  const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
  const isSvg = ext === '.svg';
  const sandboxed = resolved.isHtml || isSvg;
  const sandboxHeaders: Record<string, string> = sandboxed
    ? {
        'Content-Type': isSvg ? 'image/svg+xml' : 'text/html; charset=utf-8',
        'Content-Security-Policy': 'sandbox allow-scripts',
        'Content-Disposition': `inline; filename="${isSvg ? 'sandbox.svg' : 'sandbox.html'}"`,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      }
    : {};

  const baseHeaders: Record<string, string> = {
    ...sandboxHeaders,
    'Content-Type': sandboxed
      ? sandboxHeaders['Content-Type']
      : mimeFromExt(name),
    'Accept-Ranges': 'bytes',
    // 内容 URL 里可能带 `?ct=` 只读令牌：禁止把完整 URL 作为 Referer 发给第三方。
    // （沙箱响应头里已有同名头，这里是给视频/图片等普通资产补上。）
    'Referrer-Policy': 'no-referrer',
    // 沙箱 iframe 是 opaque origin：页面内的 fetch/XHR 到本站都算跨源，
    // 没有这个头，bundle 里的 JSON / GLTF / 贴图一律读不到。
    'Access-Control-Allow-Origin': '*',
    ...(sandboxed ? {} : {
      // 启用鉴权后不使用共享缓存，避免带令牌/登录态的媒体被代理缓存。
      'Cache-Control': isAuthEnabled()
        ? 'private, max-age=3600'
        : 'public, max-age=31536000, immutable',
    }),
  };

  // HTML：注入播放控制运行时后整文件返回（不缓存、不支持 Range）。
  // 先于 Range 分支处理：HTML 文档不需要分段，注入后长度也会变化。
  if (resolved.isHtml) {
    const raw = await fsp.readFile(resolved.absolutePath);
    const injected = injectHtmlControl(raw);
    return new NextResponse(injected as unknown as BodyInit, {
      status: 200,
      headers: {
        ...sandboxHeaders,
        'Access-Control-Allow-Origin': '*',
        'Accept-Ranges': 'none',
        'Content-Length': String(injected.length),
      },
    });
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    // 多范围请求（bytes=0-1,5-6）：RFC 9110 允许服务器不逐段满足，回退 200 全量
    // （视频 seek 只发单范围，多范围来自罕见客户端）；单范围解析失败仍是 416
    if (rangeHeader.includes(',')) {
      return new NextResponse(toWebStream(createReadStream(resolved.absolutePath)), {
        status: 200,
        headers: { ...baseHeaders, 'Content-Length': String(size) },
      });
    }
    const parsed = parseRange(rangeHeader, size);
    if (parsed === 'invalid') {
      return new NextResponse(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}` },
      });
    }
    const { start, end } = parsed;
    return new NextResponse(
      toWebStream(createReadStream(resolved.absolutePath, { start, end })),
      {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Content-Length': String(end - start + 1),
        },
      },
    );
  }

  return new NextResponse(toWebStream(createReadStream(resolved.absolutePath)), {
    status: 200,
    headers: { ...baseHeaders, 'Content-Length': String(size) },
  });
}
