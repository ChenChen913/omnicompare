#!/usr/bin/env node
/**
 * 录制基线本地服务：静态文件 + 成片上传 + 测量报告落盘。
 * 只监听 127.0.0.1，随 driver 启停，不进入产品构建。
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.BENCH_OUT ?? path.join(DIR, 'out');
const PORT = Number(process.env.BENCH_PORT ?? 4399);
mkdirSync(OUT, { recursive: true });

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.json': 'application/json; charset=utf-8',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  try {
    if (req.method === 'GET' && url.pathname === '/__bench/state') {
      const recording = ['mp4', 'webm'].map((ext) => path.join(OUT, `recording.${ext}`)).find((p) => existsSync(p));
      const reportPath = path.join(OUT, 'report.json');
      return send(
        res,
        200,
        JSON.stringify({
          recording: recording ?? null,
          report: existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : null,
        }),
        'application/json; charset=utf-8',
      );
    }

    if (req.method === 'POST' && url.pathname === '/__bench/log') {
      const text = (await readBody(req)).toString('utf8');
      console.log(`  [page] ${text}`);
      return send(res, 204, '');
    }

    if (req.method === 'POST' && url.pathname === '/__bench/upload') {
      const type = req.headers['content-type'] ?? '';
      const name = url.searchParams.get('name');
      const ext = name ? (type.includes('png') ? 'png' : 'bin') : type.includes('mp4') ? 'mp4' : 'webm';
      const body = await readBody(req);
      const filename = `${name ?? 'recording'}.${ext}`;
      writeFileSync(path.join(OUT, filename), body);
      console.log(`  [upload] ${filename} ${(body.length / 1024 / 1024).toFixed(1)}MB (${type})`);
      return send(res, 204, '');
    }

    if (req.method === 'POST' && url.pathname === '/__bench/report') {
      const body = await readBody(req);
      writeFileSync(path.join(OUT, 'report.json'), body);
      console.log(`  [report] ${body.toString('utf8').slice(0, 400)}`);
      return send(res, 204, '');
    }

    if (req.method !== 'GET') return send(res, 405, 'method not allowed');

    const rel = url.pathname === '/' ? '/bench.html' : url.pathname;
    const file = path.join(DIR, path.normalize(rel).replace(/^([/\\])+/, ''));
    if (!file.startsWith(DIR) || !existsSync(file)) return send(res, 404, 'not found');
    const ext = path.extname(file).toLowerCase();
    const body = readFileSync(file);
    // 视频必须支持 Range，否则 Chrome 可能一直停在 readyState=1
    const range = req.headers.range;
    if (range && ext === '.mp4') {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m?.[1] ? Number(m[1]) : 0;
      const end = m?.[2] ? Number(m[2]) : body.length - 1;
      const slice = body.subarray(start, Math.min(end, body.length - 1) + 1);
      res.writeHead(206, {
        'content-type': mime[ext],
        'content-range': `bytes ${start}-${start + slice.length - 1}/${body.length}`,
        'accept-ranges': 'bytes',
        'content-length': slice.length,
        'cache-control': 'no-store',
      });
      return res.end(slice);
    }
    res.setHeader('accept-ranges', 'bytes');
    return send(res, 200, body, mime[ext] ?? 'application/octet-stream');
  } catch (err) {
    return send(res, 500, err instanceof Error ? err.message : String(err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`recording bench server: http://127.0.0.1:${PORT}/bench.html?duration=12000`);
});
