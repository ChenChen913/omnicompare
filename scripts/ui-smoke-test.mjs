#!/usr/bin/env node
/**
 * 本地 UI 冒烟测试（不依赖 Playwright：直接走 Edge/Chrome 的 CDP）
 *
 * 用法：
 *   node scripts/ui-smoke-test.mjs http://127.0.0.1:3100
 *   node scripts/ui-smoke-test.mjs http://127.0.0.1:3101 test-pass-12345   # 启用鉴权的实例
 *
 * 覆盖：
 * - 首页真实渲染（React 无运行时异常）
 * - 评测入口可见、点击后弹窗标题正确
 * - 1440px 桌面与 390px 移动视口均无横向溢出
 * - 截图落盘 scripts/shots/ui-*.png（gitignore 已排除）
 * - 传入密码时：登录、会话/内容 Cookie 注入、带令牌的媒体渲染
 *
 * 说明：本脚本需要本机安装 Edge（Windows）或 Chrome，CI 不跑；
 * 只用于 UI 改动后的本地回归，避免为一个冒烟脚本引入 Playwright 大依赖。
 */
import { spawn } from 'child_process';
import { promises as fsp } from 'fs';
import path from 'path';
import os from 'os';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const PASSWORD = process.argv[3] ?? process.env.OMNI_UI_PASSWORD ?? '';
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const OUT_DIR = path.join(process.cwd(), 'scripts', 'shots');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);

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
let authCookies = [];

async function loginIfNeeded() {
  if (!PASSWORD) return;
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`UI 测试登录失败：${res.status}`);
  authCookies = (res.headers.getSetCookie?.() ?? [])
    .map((c) => c.split(';')[0])
    .filter(Boolean);
}

async function api(method, p, opts = {}) {
  const init = { method, headers: { ...(opts.headers ?? {}) } };
  if (authCookies.length) init.headers.cookie = authCookies.join('; ');
  if (opts.json) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.json);
  } else if (opts.form) init.body = opts.form;
  const res = await fetch(`${BASE}${p}`, init);
  return { status: res.status, body: await res.json().catch(() => null) };
}

/** 极简 CDP 客户端：请求/响应 + 事件等待 */
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`CDP 超时：${method}`));
      }, 15000);
    });
  }
}

async function waitForPort() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return await r.json();
    } catch {
      /* 还没起来 */
    }
    await sleep(250);
  }
  throw new Error('浏览器调试端口未就绪');
}

async function main() {
  await fsp.mkdir(OUT_DIR, { recursive: true });
  await loginIfNeeded();
  const profile = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-ui-'));

  console.log('准备测试内容…');
  const up = new FormData();
  up.append('file', new Blob([PNG], { type: 'image/png' }), 'pixel.png');
  up.append('slot', '0');
  const uploaded = await fetch(`${BASE}/api/videos/upload`, {
    method: 'POST',
    body: up,
    headers: authCookies.length ? { cookie: authCookies.join('; ') } : {},
  });
  if (!uploaded.ok) throw new Error(`上传测试图失败：${uploaded.status}`);
  const patch = await api('PATCH', '/api/videos', {
    json: { slot: 0, title: 'UI 冒烟模型', eval: { model: 'GPT-UI', rating: 4, prompt: '冒烟' } },
  });
  if (patch.status !== 200) throw new Error(`写入评测失败：${patch.status}`);

  // 第二个内容只上传、不打分：验证「部分评分」时按评分排序仍能提交完整排列
  const grow = await api('PATCH', '/api/videos/layout', { json: { count: 2, layout: 'auto' } });
  if (grow.status !== 200) throw new Error(`扩容到 2 个位置失败：${grow.status}`);
  const up2 = new FormData();
  up2.append('file', new Blob([PNG], { type: 'image/png' }), 'pixel2.png');
  up2.append('slot', '1');
  const uploaded2 = await fetch(`${BASE}/api/videos/upload`, {
    method: 'POST',
    body: up2,
    headers: authCookies.length ? { cookie: authCookies.join('; ') } : {},
  });
  if (!uploaded2.ok) throw new Error(`上传第二张测试图失败：${uploaded2.status}`);
  const patch2 = await api('PATCH', '/api/videos', {
    json: { slot: 1, title: 'UI 冒烟模型 B', eval: { model: 'Claude-UI', rating: 5 } },
  });
  if (patch2.status !== 200) throw new Error(`写入第二条评测失败：${patch2.status}`);

  const chrome = spawn(EDGE, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    ...(process.env.CHROME_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-setuid-sandbox'] : []),
    '--hide-scrollbars',
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    const version = await waitForPort();
    console.log(`浏览器：${version.Browser}`);

    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    const cdp = new Cdp(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');

    if (authCookies.length) {
      await cdp.send('Network.enable');
      for (const pair of authCookies) {
        const idx = pair.indexOf('=');
        if (idx <= 0) continue;
        await cdp.send('Network.setCookie', {
          name: pair.slice(0, idx),
          value: pair.slice(idx + 1),
          url: `${BASE}/`,
          path: '/',
        });
      }
    }

    async function load(url, width, height, mobile = false) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile,
      });
      await cdp.send('Page.navigate', { url });
      // 等待 load + 一帧渲染稳定（比监听事件简单可靠）
      for (let i = 0; i < 40; i += 1) {
        await sleep(200);
        const r = await cdp.send('Runtime.evaluate', {
          expression: 'document.readyState + "|" + (document.querySelectorAll("main,[data-sidebar-root]").length)',
          returnByValue: true,
        });
        if (String(r.result.value).startsWith('complete|') && !String(r.result.value).endsWith('|0')) break;
      }
      await sleep(600);
    }

    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    };

    console.log('\n=== 桌面端 1440×900 ===');
    await load(`${BASE}/`, 1440, 900);
    const errors = cdp.events
      .filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'))
      .map((e) => e.params?.entry?.text ?? e.params?.exceptionDetails?.text ?? 'unknown');
    check('页面无 JS 运行时错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    check('标题正确', (await evalJs('document.title')).includes('OmniCompare'));
    check('卡片已渲染', (await evalJs('document.querySelectorAll("[aria-label^=\\"位置 1 的评测\\"]").length')) === 1);
    const mediaExpr = PASSWORD
      ? '[...document.images].some(i=>i.src.includes("/api/files/") && i.src.includes("ct=") && i.naturalWidth>0)'
      : '[...document.images].some(i=>i.src.includes("/api/files/") && i.naturalWidth>0)';
    check('媒体图片加载成功（鉴权实例带内容令牌）', await evalJs(mediaExpr));
    check('评分徽标显示 4', (await evalJs('document.querySelector("[aria-label^=\\"位置 1 的评测\\"]")?.innerText.trim()')) === '4');

    await evalJs('document.querySelector("[aria-label^=\\"位置 1 的评测\\"]").click()');
    await sleep(500);
    check('评测弹窗打开', (await evalJs('document.body.innerText.includes("评测 · 位置 1")')));
    check('弹窗回填模型名', (await evalJs('document.querySelector("input[placeholder*=\\"GPT-5\\"]")?.value')) === 'GPT-UI');

    // 关闭评测弹窗 → 打开评测汇总 → 按评分排序（含未评分项，覆盖完整排列提交）
    await evalJs('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="取消")?.click()');
    await sleep(350);
    await evalJs('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("评测汇总"))?.click()');
    await sleep(500);
    check('评测汇总弹窗打开', await evalJs('document.body.innerText.includes("按评分排序")'));
    await evalJs('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("按评分排序"))?.click()');
    await sleep(900);
    check(
      '部分评分时按评分排序成功（最高分排到位置 1）',
      (await evalJs('document.querySelector("[aria-label^=\\"位置 1 的评测\\"]")?.innerText.trim()')) === '5',
    );
    check('排序后无接口错误提示', !(await evalJs('document.body.innerText.includes("排序数组")')));

    const shot1 = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-desktop.png'), Buffer.from(shot1.data, 'base64'));

    console.log('\n=== 移动端 390×844 ===');
    await evalJs('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
    await load(`${BASE}/`, 390, 844, true);
    const overflow = await evalJs('document.documentElement.scrollWidth - window.innerWidth');
    check('无横向溢出', overflow <= 1, `scrollWidth 超出 ${overflow}px`);
    const shot2 = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-mobile.png'), Buffer.from(shot2.data, 'base64'));

    ws.close();
    console.log(`\n截图：${OUT_DIR}\\ui-desktop.png / ui-mobile.png`);
  } finally {
    chrome.kill();
    await fsp.rm(profile, { recursive: true, force: true }).catch(() => {});
    await api('DELETE', '/api/videos?all=1').catch(() => {});
  }

  console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
