#!/usr/bin/env node
/**
 * 会话 / 内容令牌轮换测试（需要先 `bun run build`，使用 .next/standalone/server.js）
 *
 * 运行：node scripts/api-session-rotation-test.mjs
 *
 * 验证的核心承诺：**改访问密码、改 OMNI_SESSION_SECRET 都能让旧会话与旧内容令牌立即失效**，
 * 且两种配置组合（只用密码 / 密码 + Secret）行为一致。
 * 历史缺陷：sessionKey() 在设置 Secret 后就不再混入密码，只改密码时旧会话仍然有效（200）。
 *
 * 这个脚本会自己起停服务（临时数据目录 + 127.0.0.1:3220），不接触真实 data/。
 */
import { spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, '.next', 'standalone', 'server.js');
const PORT = 3220;
const BASE = `http://127.0.0.1:${PORT}`;

const P1 = 'rotation-pass-one-111';
const P2 = 'rotation-pass-two-222';
const P3 = 'rotation-pass-three-333';
const S1 = 'rotation-secret-alpha';
const S2 = 'rotation-secret-beta';

let passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  ✅ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ❌ ${name}${detail ? `\n       ${detail}` : ''}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let child = null;
let dataDir = '';

function start(password, secret) {
  const env = { ...process.env, PORT: String(PORT), HOSTNAME: '127.0.0.1', NODE_ENV: 'production', OMNI_DATA_DIR: dataDir };
  delete env.OMNI_SESSION_SECRET;
  delete env.OMNI_TRUST_PROXY;
  if (password) env.OMNI_ACCESS_PASSWORD = password;
  else delete env.OMNI_ACCESS_PASSWORD;
  if (secret) env.OMNI_SESSION_SECRET = secret;
  child = spawn(process.execPath, [SERVER], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  return child;
}

async function stop() {
  if (!child) return;
  const proc = child;
  child = null;
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  await Promise.race([exited, sleep(5000)]);
  if (proc.exitCode === null) proc.kill('SIGKILL');
  // 端口释放后再起下一个实例
  for (let i = 0; i < 40; i += 1) {
    try {
      await fetch(`${BASE}/api`, { signal: AbortSignal.timeout(500) });
    } catch {
      return;
    }
    await sleep(100);
  }
}

async function waitReady() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await fetch(`${BASE}/api`, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error('服务 20s 内未就绪');
}

async function login(password) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const cookies = res.headers.getSetCookie?.() ?? [];
  const pick = (name) => {
    const raw = cookies.find((c) => c.startsWith(`${name}=`)) ?? '';
    return decodeURIComponent((raw.split(';')[0] ?? '').slice(name.length + 1));
  };
  return { status: res.status, session: pick('omnicompare_session'), content: pick('omnicompare_content') };
}

async function projectsStatus(cookie) {
  const res = await fetch(`${BASE}/api/projects`, { headers: cookie ? { cookie } : {} });
  return res.status;
}

async function fileStatus(name, token) {
  const res = await fetch(`${BASE}/api/files/${encodeURIComponent(name)}?ct=${encodeURIComponent(token)}`);
  return res.status;
}

async function main() {
  await fsp.access(SERVER).catch(() => {
    console.error(`找不到 ${SERVER}，请先运行 bun run build`);
    process.exit(2);
  });
  dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-rotation-'));
  console.log(`OmniCompare 会话轮换测试 → ${BASE}\n临时数据：${dataDir}\n`);

  console.log('=== 配置 A：只设访问密码 ===');
  start(P1);
  await waitReady();
  const a = await login(P1);
  check('登录成功并下发会话 / 内容令牌', a.status === 200 && !!a.session && !!a.content, JSON.stringify(a).slice(0, 120));
  check('会话可访问受保护 API', (await projectsStatus(`omnicompare_session=${a.session}`)) === 200);

  // 准备一个文件用于验证内容令牌
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nH0AAAAASUVORK5CYII=',
    'base64',
  );
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'rotation.png');
  fd.append('slot', '0');
  const up = await fetch(`${BASE}/api/videos/upload`, {
    method: 'POST',
    body: fd,
    headers: { cookie: `omnicompare_session=${a.session}` },
  });
  const upBody = await up.json().catch(() => ({}));
  const fileName = upBody?.slots?.[0]?.image?.filename;
  check('上传一张图（用于内容令牌测试）', up.status === 200 && !!fileName, `${up.status} ${JSON.stringify(upBody).slice(0, 120)}`);
  check('内容令牌可读文件', fileName ? (await fileStatus(fileName, a.content)) === 200 : false);

  await stop();
  start(P2);
  await waitReady();
  check('只改密码（无 Secret）：旧会话 401', (await projectsStatus(`omnicompare_session=${a.session}`)) === 401);
  check('只改密码（无 Secret）：旧内容令牌 401', fileName ? (await fileStatus(fileName, a.content)) === 401 : false);
  const a2 = await login(P2);
  check('新密码可登录', a2.status === 200 && !!a2.session);

  await stop();
  console.log('\n=== 配置 B：访问密码 + OMNI_SESSION_SECRET ===');
  start(P2, S1);
  await waitReady();
  const b = await login(P2);
  check('带 Secret 时登录成功', b.status === 200 && !!b.session && !!b.content);
  check('带 Secret 时会话可用', (await projectsStatus(`omnicompare_session=${b.session}`)) === 200);
  check('带 Secret 时内容令牌可用', fileName ? (await fileStatus(fileName, b.content)) === 200 : false);

  await stop();
  start(P3, S1);
  await waitReady();
  check(
    '只改密码（Secret 不变）：旧会话立即 401（历史缺陷回归）',
    (await projectsStatus(`omnicompare_session=${b.session}`)) === 401,
  );
  check(
    '只改密码（Secret 不变）：旧内容令牌立即 401',
    fileName ? (await fileStatus(fileName, b.content)) === 401 : false,
  );
  const c = await login(P3);
  check('新密码可登录（Secret 不变）', c.status === 200 && !!c.session);

  await stop();
  start(P3, S2);
  await waitReady();
  check('只改 Secret：旧会话 401', (await projectsStatus(`omnicompare_session=${c.session}`)) === 401);
  check('只改 Secret：旧内容令牌 401', fileName ? (await fileStatus(fileName, c.content)) === 401 : false);
  const d = await login(P3);
  check('密码不变、Secret 轮换后仍可登录', d.status === 200 && !!d.session);
  check('新会话可用', (await projectsStatus(`omnicompare_session=${d.session}`)) === 200);

  await stop();
  await fsp.rm(dataDir, { recursive: true, force: true }).catch(() => {});

  console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
  if (failures.length > 0) {
    console.log(failures.map((f) => ` - ${f}`).join('\n'));
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error(err);
  await stop().catch(() => {});
  if (dataDir) await fsp.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  process.exit(1);
});
