#!/usr/bin/env node
/**
 * Docker 容器运行时测试（不是只 build）：真起容器、真挂卷、真重启。
 *
 * 运行：node scripts/docker-runtime-test.mjs [--image omnicompare:ci] [--port 3199]
 * 前置：docker daemon 可用；镜像已构建（CI 的 docker job 在上一步 build）。
 *
 * 覆盖：
 * 1. 镜像自带 HEALTHCHECK，容器能启动并转为 healthy
 * 2. /api 公开可访问；/api/projects 未登录 401；错误密码 401；正确密码 200
 * 3. 登录后可新建项目（数据写进挂载卷）
 * 4. docker restart 后项目仍在（卷持久化 + 进程重启）
 * 5. 实例备份返回合法 zip
 * 6. 换一个全新数据卷启动，恢复备份后项目仍在（备份/恢复在容器里可用）
 *
 * 边界：不使用 compose（compose 的端口/容器名是固定值，测试会与真实部署冲突），
 * 但镜像、环境变量、数据目录与 compose 完全一致；compose 配置由 CI 单独 `docker compose config` 校验。
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const IMAGE = argOf('--image', 'omnicompare:ci');
const PORT = Number(argOf('--port', '3199'));
const PASSWORD = 'docker-runtime-pass-9f3a';
const BASE = `http://127.0.0.1:${PORT}`;
const NAME_PREFIX = `omnicompare-rt-${process.pid}`;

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

function docker(argv, { allowFail = false } = {}) {
  const r = spawnSync('docker', argv, { encoding: 'utf8', timeout: 120_000 });
  if (!allowFail && r.status !== 0) {
    throw new Error(`docker ${argv.join(' ')} 失败（${r.status}）\n${r.stdout}\n${r.stderr}`);
  }
  return r;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealthy(name, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    const r = docker(['inspect', '--format', '{{.State.Health.Status}}', name], { allowFail: true });
    last = (r.stdout ?? '').trim();
    if (last === 'healthy') return true;
    if (last === 'unhealthy') return false;
    await sleep(1000);
  }
  console.log(`       最后健康状态：${last || '(空)'}`);
  return false;
}

async function http(method, pathname, { cookie, body, headers = {}, raw = false } = {}) {
  if (execMode) return execHttp(method, pathname, { cookie, body, raw });
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  /* 宿主到容器的 keep-alive 连接可能在剪辑导出（约 7s 无请求）期间被服务端回收，
     GET 遇到复用死连接时重试一次；POST 不重试，避免重复创建/恢复。 */
  let res;
  for (let attempt = 0; ; attempt += 1) {
    try {
      res = await fetch(`${BASE}${pathname}`, { method, headers: h, body });
      break;
    } catch (err) {
      if (method !== 'GET' || attempt >= 2) {
        throw new Error(`${method} ${pathname} 请求失败：${err.cause?.code ?? err.message}`);
      }
      await sleep(300);
    }
  }
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  if (!raw) {
    try {
      json = JSON.parse(buf.toString('utf8'));
    } catch {
      /* 非 JSON */
    }
  }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
  return { status: res.status, headers: res.headers, buf, json, cookie: cookieHeader };
}

let execMode = false;
let activeContainer = '';
let scratchDir = '';
const clientInstalled = new Set();
const CLIENT_SRC = path.join(import.meta.dirname, 'docker-runtime-client.mjs');

function execHttp(method, pathname, { cookie, body }) {
  const name = activeContainer;
  const run = (action, payload) => {
    if (!clientInstalled.has(name)) {
      docker(['cp', CLIENT_SRC, `${name}:/tmp/rt-client.mjs`]);
      clientInstalled.add(name);
    }
    const r = spawnSync('docker', ['exec', name, 'node', '/tmp/rt-client.mjs', action, JSON.stringify(payload ?? {})], {
      encoding: 'utf8',
      timeout: 60_000,
    });
    const line = (r.stdout ?? '').trim().split('\n').pop();
    if (r.status !== 0 || !line) throw new Error(`容器内请求失败（${action}）：${r.stderr || r.stdout}`);
    const parsed = JSON.parse(line);
    if (parsed.error) throw new Error(`容器内请求失败（${action}）：${parsed.error}`);
    return parsed;
  };

  if (method === 'GET' && pathname === '/api') {
    const r = run('probe');
    return { status: r.status, headers: new Headers(), buf: Buffer.alloc(0), json: r.json, cookie: '' };
  }
  if (method === 'GET' && pathname === '/api/projects') {
    const r = run('projects', { cookie });
    return { status: r.status, headers: new Headers(), buf: Buffer.alloc(0), json: r.json, cookie: '' };
  }
  if (method === 'POST' && pathname === '/api/auth/login') {
    const r = run('login', { password: JSON.parse(body).password });
    return { status: r.status, headers: new Headers(), buf: Buffer.alloc(0), json: r.json, cookie: r.cookie };
  }
  if (method === 'POST' && pathname === '/api/projects') {
    const r = run('create', { cookie, name: JSON.parse(body).name });
    return { status: r.status, headers: new Headers(), buf: Buffer.alloc(0), json: r.json, cookie: '' };
  }
  if (method === 'GET' && pathname === '/api/backup') {
    const r = run('backup', { cookie });
    const local = path.join(scratchDir, 'rt-backup.zip');
    docker(['cp', `${name}:/tmp/rt-backup.zip`, local]);
    const headers = new Headers();
    if (r.projects) headers.set('x-backup-projects', String(r.projects));
    return { status: r.status, headers, buf: readFileSync(local), json: null, cookie: '' };
  }
  if (method === 'POST' && pathname === '/api/backup/restore') {
    const local = path.join(scratchDir, 'rt-restore.zip');
    writeFileSync(local, body);
    docker(['cp', local, `${name}:/tmp/rt-restore.zip`]);
    const r = run('restore', { cookie, path: '/tmp/rt-restore.zip' });
    return { status: r.status, headers: new Headers(), buf: Buffer.alloc(0), json: r.json, cookie: '' };
  }
  throw new Error(`exec 模式未实现的请求：${method} ${pathname}`);
}

function containerLogs(name) {
  const r = docker(['logs', '--tail', '60', name], { allowFail: true });
  return `${r.stdout ?? ''}${r.stderr ?? ''}`;
}

const created = [];
const createdVolumes = [];
const tempDirs = [];

function createVolume(name) {
  docker(['volume', 'create', name]);
  createdVolumes.push(name);
}

function startContainer(name, volume, port) {
  created.push(name);
  docker([
    'run', '-d',
    '--name', name,
    '-p', `127.0.0.1:${port}:3000`,
    // 用 Docker 命名卷而不是宿主 bind mount：CI 上宿主 uid 与容器内 root
    // 会让测试收尾 rm -rf 拿到 EACCES；命名卷由 Docker 管理权限，且同样
    // 覆盖「数据写在卷里、重启/换容器仍在」这条路径。
    '-v', `${volume}:/app/data`,
    '-e', `OMNI_ACCESS_PASSWORD=${PASSWORD}`,
    '-e', 'OMNI_TRUST_PROXY=0',
    // 只缩短健康检查节奏，检查命令仍是镜像里那条
    '--health-interval=2s',
    '--health-timeout=3s',
    '--health-retries=30',
    '--health-start-period=3s',
    IMAGE,
  ]);
}

function rmContainer(name) {
  docker(['rm', '-f', name], { allowFail: true });
}

async function main() {
  console.log(`=== Docker 运行时测试（镜像 ${IMAGE}，端口 ${PORT}）===`);

  const info = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 30_000 });
  if (info.status !== 0) {
    throw new Error(`docker daemon 不可用：${info.stderr || info.stdout}`);
  }
  console.log(`  Docker Engine ${info.stdout.trim()}`);

  const imageInspect = JSON.parse(docker(['image', 'inspect', IMAGE]).stdout)[0];
  check('镜像自带 HEALTHCHECK', Boolean(imageInspect?.Config?.Healthcheck?.Test?.length));

  const scratch = mkdtempSync(path.join(os.tmpdir(), 'omni-docker-backup-'));
  scratchDir = scratch;
  tempDirs.push(scratch);
  const nameA = `${NAME_PREFIX}-a`;
  const nameB = `${NAME_PREFIX}-b`;
  const volumeA = `${NAME_PREFIX}-vol-a`;
  const volumeB = `${NAME_PREFIX}-vol-b`;

  console.log('\n=== 1. 启动容器（挂载空卷 A + 访问密码）===');
  createVolume(volumeA);
  startContainer(nameA, volumeA, PORT);
  activeContainer = nameA;
  check('容器进入 healthy', await waitHealthy(nameA), containerLogs(nameA));

  // Docker Desktop / WSL2 上端口发布偶尔整体失效（宿主 netstat 完全看不到映射端口，
  // 容器内 3000 正常）。这属于宿主网络环境，不是应用缺陷；此时改为容器内请求，
  // 仍然验证同一个容器与数据卷。CI 的 Linux runner 走正常端口路径。
  try {
    const probe = await fetch(`${BASE}/api`, { signal: AbortSignal.timeout(5000) });
    if (!probe.ok) throw new Error(`HTTP ${probe.status}`);
  } catch (err) {
    execMode = true;
    const mapped = docker(['port', nameA], { allowFail: true }).stdout?.trim() || '(空)';
    console.log(`  ⚠️ 宿主端口 ${PORT} 不可达（${err.message}），改用容器内请求；docker port: ${mapped}`);
  }

  const api = await http('GET', '/api');
  check('公开探针 /api 返回 200', api.status === 200);

  const denied = await http('GET', '/api/projects');
  check('未登录访问 /api/projects 返回 401', denied.status === 401, `实际 ${denied.status}`);

  const badLogin = await http('POST', '/api/auth/login', {
    body: JSON.stringify({ password: 'wrong-password' }),
    headers: { 'content-type': 'application/json' },
  });
  check('错误密码返回 401', badLogin.status === 401, `实际 ${badLogin.status}`);

  const login = await http('POST', '/api/auth/login', {
    body: JSON.stringify({ password: PASSWORD }),
    headers: { 'content-type': 'application/json' },
  });
  check('正确密码登录成功', login.status === 200 && login.cookie.includes('omnicompare_session='), `实际 ${login.status}`);
  const cookie = login.cookie;

  const before = await http('GET', '/api/projects', { cookie });
  check('登录后可读项目列表', before.status === 200 && Array.isArray(before.json), `实际 ${before.status}`);

  const projectName = `Docker 持久化 ${Date.now()}`;
  const create = await http('POST', '/api/projects', {
    cookie,
    body: JSON.stringify({ name: projectName }),
    headers: { 'content-type': 'application/json' },
  });
  const projectId = create.json?.id;
  check('容器内新建项目成功', create.status === 201 && typeof projectId === 'string', `实际 ${create.status}`);

  const listAfterCreate = await http('GET', '/api/projects', { cookie });
  check(
    '新项目出现在列表中',
    Array.isArray(listAfterCreate.json) && listAfterCreate.json.some((p) => p.id === projectId),
  );

  console.log('\n=== 1b. 容器内真实 FFmpeg 剪辑导出 ===');
  try {
    const smokeSrc = path.join(import.meta.dirname, 'docker-edit-smoke.mjs');
    docker(['cp', smokeSrc, `${activeContainer}:/tmp/rt-edit-smoke.mjs`]);
    const r = spawnSync(
      'docker',
      ['exec', activeContainer, 'node', '/tmp/rt-edit-smoke.mjs', cookie, projectId],
      { encoding: 'utf8', timeout: 240_000 },
    );
    const line = (r.stdout ?? '').trim().split('\n').pop();
    if (!line) throw new Error(`容器内剪辑冒烟无输出：${(r.stderr ?? '').slice(-2000)}`);
    const result = JSON.parse(line);
    for (const item of result.checks ?? []) check(`容器内剪辑：${item.name}`, item.ok, item.detail);
    if (result.error) check('容器内剪辑冒烟无异常', false, result.error);
    if (result.size) console.log(`       成片 ${result.size} bytes，时长 ${result.duration}s`);
  } catch (err) {
    check('容器内剪辑冒烟执行', false, String(err.message).slice(0, 2000));
  }

  const backup = await http('GET', '/api/backup', { cookie, raw: true });
  const isZip = backup.buf.subarray(0, 2).toString('latin1') === 'PK';
  check('实例备份返回 zip', backup.status === 200 && isZip, `实际 ${backup.status}`);
  check('备份声明的项目数 ≥ 1', Number(backup.headers.get('x-backup-projects') ?? 0) >= 1);
  const backupPath = path.join(scratch, `omni-backup-${process.pid}.zip`);
  writeFileSync(backupPath, backup.buf);

  console.log('\n=== 2. docker restart 后数据仍在（卷持久化）===');
  docker(['restart', nameA]);
  check('重启后重新 healthy', await waitHealthy(nameA), containerLogs(nameA));
  const afterRestart = await http('GET', '/api/projects', { cookie });
  check(
    '重启后项目仍在',
    afterRestart.status === 200 && Array.isArray(afterRestart.json) && afterRestart.json.some((p) => p.id === projectId),
    `实际 ${afterRestart.status}`,
  );

  console.log('\n=== 3. 全新数据卷 + 恢复备份 ===');
  rmContainer(nameA);
  createVolume(volumeB);
  startContainer(nameB, volumeB, PORT);
  activeContainer = nameB;
  check('第二个容器 healthy', await waitHealthy(nameB), containerLogs(nameB));

  const loginB = await http('POST', '/api/auth/login', {
    body: JSON.stringify({ password: PASSWORD }),
    headers: { 'content-type': 'application/json' },
  });
  check('新卷上密码登录成功', loginB.status === 200);

  const empty = await http('GET', '/api/projects', { cookie: loginB.cookie });
  // 空卷上默认项目要等首次访问默认项目清单时（ensureDefaultProject）才落盘，
  // 所以这里断言「没有用户项目」，而不是「恰好 1 个默认项目」。
  check('新卷初始没有用户项目', Array.isArray(empty.json) && empty.json.length === 0, `实际 ${empty.json?.length}`);

  const restore = await http('POST', '/api/backup/restore', {
    cookie: loginB.cookie,
    body: backup.buf,
    headers: { 'content-type': 'application/zip' },
  });
  check('恢复备份返回 201', restore.status === 201, `实际 ${restore.status} ${JSON.stringify(restore.json)}`);

  const restored = await http('GET', '/api/projects', { cookie: loginB.cookie });
  check(
    '恢复后项目出现在新卷',
    Array.isArray(restored.json) && restored.json.some((p) => p.name === projectName),
    JSON.stringify(restored.json?.map((p) => p.name)),
  );

  rmContainer(nameB);
  rmSync(backupPath, { force: true });
}

main()
  .catch((err) => {
    console.error(`\n❌ 运行时测试异常：${err.message}`);
    if (activeContainer) {
      const state = docker(
        ['inspect', '--format', '{{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}', activeContainer],
        { allowFail: true },
      );
      console.error(`容器状态：${(state.stdout ?? '').trim() || '(未知)'}`);
      console.error(`容器日志尾部：\n${containerLogs(activeContainer)}`);
    }
    failures.push('运行时测试异常');
  })
  .finally(() => {
    for (const name of created) rmContainer(name);
    for (const volume of createdVolumes) docker(['volume', 'rm', '-f', volume], { allowFail: true });
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
    console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
    if (failures.length > 0) {
      console.log(failures.map((f) => ` - ${f}`).join('\n'));
      process.exit(1);
    }
  });
