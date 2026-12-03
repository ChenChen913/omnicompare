#!/usr/bin/env node
/**
 * 在容器内部执行的 HTTP 客户端（由 docker-runtime-test.mjs 用 docker exec 调用）。
 *
 * 为什么需要它：部分 Docker Desktop / WSL2 环境的端口发布不可用（宿主 netstat 看不到
 * 映射端口），但容器内服务完全正常。此时改为在容器网络命名空间内发请求，
 * 仍然验证的是同一个容器、同一个数据卷，不依赖宿主端口转发。
 *
 * 用法：node /tmp/rt-client.mjs <action> <jsonPayload>
 * 输出：一行 JSON（buffer 类结果写文件，只回元数据）
 */
import { readFile, writeFile } from 'node:fs/promises';

const BASE = process.env.RT_BASE ?? 'http://127.0.0.1:3000';
const action = process.argv[2];
const payload = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const BACKUP_PATH = '/tmp/rt-backup.zip';

function cookieHeader(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

async function request(method, pathname, { cookie, body, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  const res = await fetch(`${BASE}${pathname}`, { method, headers: h, body });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(buf.toString('utf8'));
  } catch {
    /* 非 JSON */
  }
  return { status: res.status, json, buf, cookie: cookieHeader(res), headers: res.headers };
}

const out = (obj) => process.stdout.write(JSON.stringify(obj));

try {
  if (action === 'probe') {
    const r = await request('GET', '/api');
    out({ status: r.status, json: r.json });
  } else if (action === 'projects') {
    const r = await request('GET', '/api/projects', { cookie: payload.cookie });
    out({ status: r.status, json: r.json });
  } else if (action === 'login') {
    const r = await request('POST', '/api/auth/login', {
      body: JSON.stringify({ password: payload.password }),
      headers: { 'content-type': 'application/json' },
    });
    out({ status: r.status, json: r.json, cookie: r.cookie });
  } else if (action === 'create') {
    const r = await request('POST', '/api/projects', {
      cookie: payload.cookie,
      body: JSON.stringify({ name: payload.name }),
      headers: { 'content-type': 'application/json' },
    });
    out({ status: r.status, json: r.json });
  } else if (action === 'backup') {
    const r = await request('GET', '/api/backup', { cookie: payload.cookie });
    await writeFile(BACKUP_PATH, r.buf);
    out({
      status: r.status,
      size: r.buf.length,
      isZip: r.buf.subarray(0, 2).toString('latin1') === 'PK',
      projects: r.headers.get('x-backup-projects'),
    });
  } else if (action === 'restore') {
    const buf = await readFile(payload.path);
    const r = await request('POST', '/api/backup/restore', {
      cookie: payload.cookie,
      body: buf,
      headers: { 'content-type': 'application/zip' },
    });
    out({ status: r.status, json: r.json });
  } else {
    throw new Error(`未知 action: ${action}`);
  }
} catch (err) {
  out({ error: err.message });
  process.exitCode = 1;
}
