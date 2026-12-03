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
 * - 顶部设置弹窗居中、右上角关闭、点击遮罩关闭、移动端不越界
 * - 专注模式矩阵 → 逐个视频（四视频顺序、自动连播、手动切换、暂停、自动播放开关、动效下拉菜单）
 * - 逐个模式直连原始视频文件（非 blob / 非 canvas 合成）
 * - 1440px 桌面与 390px 移动视口均无横向溢出
 * - 截图落盘 scripts/shots/ui-*.png（gitignore 已排除）
 * - 传入密码时：登录、会话/内容 Cookie 注入、带令牌的媒体渲染
 *
 * 说明：本脚本走本机 Edge/Chrome 的 CDP，无 Playwright 依赖；CI 的 ui job 也会跑。
 * 视频用例使用 scripts/fixtures/focus-*.webm（1.2s / 640×360 / 无音轨），
 * 避免依赖 ffmpeg，也不会触碰真实数据。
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
const VIDEO_FIXTURES = path.join(process.cwd(), 'scripts', 'fixtures');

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

/** 上传一个仓库内置的 1.2s WebM 测试视频（无音轨，640×360） */
async function uploadVideoFixture(n, slot) {
  const buf = await fsp.readFile(path.join(VIDEO_FIXTURES, `focus-${n}.webm`));
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'video/webm' }), `focus-${n}.webm`);
  fd.append('slot', String(slot));
  const res = await fetch(`${BASE}/api/videos/upload`, {
    method: 'POST',
    body: fd,
    headers: authCookies.length ? { cookie: authCookies.join('; ') } : {},
  });
  if (!res.ok) throw new Error(`上传测试视频 ${n} 失败：${res.status}`);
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
    json: {
      slot: 0,
      title: 'UI 冒烟模型',
      eval: { model: 'GPT-UI', rating: 4, durationMs: 10_000, costUSD: 0.1, prompt: '冒烟' },
    },
  });
  if (patch.status !== 200) throw new Error(`写入评测失败：${patch.status}`);

  // 第二个内容用「小写 + 空格」的写法，验证模型名归一化合并；第三条只填耗时/成本不打分，
  // 验证「未评分条目的耗时/成本仍计入统计」——这是本轮修复的统计口径缺陷。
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
    json: { slot: 1, title: 'UI 冒烟模型 B', eval: { model: 'gpt ui', rating: 5, durationMs: 20_000, costUSD: 0.2 } },
  });
  if (patch2.status !== 200) throw new Error(`写入第二条评测失败：${patch2.status}`);

  const grow3 = await api('PATCH', '/api/videos/layout', { json: { count: 3, layout: 'auto' } });
  if (grow3.status !== 200) throw new Error(`扩容到 3 个位置失败：${grow3.status}`);
  const up3 = new FormData();
  up3.append('file', new Blob([PNG], { type: 'image/png' }), 'pixel3.png');
  up3.append('slot', '2');
  const uploaded3 = await fetch(`${BASE}/api/videos/upload`, {
    method: 'POST',
    body: up3,
    headers: authCookies.length ? { cookie: authCookies.join('; ') } : {},
  });
  if (!uploaded3.ok) throw new Error(`上传第三张测试图失败：${uploaded3.status}`);
  const patch3 = await api('PATCH', '/api/videos', {
    json: { slot: 2, title: 'UI 冒烟模型 C', eval: { model: 'GPT-UI', durationMs: 30_000, costUSD: 0.3 } },
  });
  if (patch3.status !== 200) throw new Error(`写入第三条评测失败：${patch3.status}`);

  const chrome = spawn(EDGE, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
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

    /** 真实鼠标点击：Radix 下拉菜单在 pointerdown 打开，仅 dispatch click 不够 */
    async function clickElement(selector) {
      const point = await evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!point) return false;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: point.x,
        y: point.y,
        button: 'left',
        clickCount: 1,
      });
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: point.x,
        y: point.y,
        button: 'left',
        clickCount: 1,
      });
      return true;
    }

    /** 轮询一个返回布尔值的表达式，用于播放/切换等异步状态 */
    async function waitFor(expression, timeout = 8000) {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (await evalJs(expression)) return true;
        await sleep(150);
      }
      return false;
    }

    console.log('\n=== 桌面端 1440×900 ===');
    await load(`${BASE}/`, 1440, 900);
    const errors = cdp.events
      .filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'))
      .map((e) => e.params?.entry?.text ?? e.params?.exceptionDetails?.text ?? 'unknown');
    check('页面无 JS 运行时错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    check('标题正确', (await evalJs('document.title')).includes('OmniCompare'));
    check(
      '浏览器标签页使用与左上角一致的蓝色品牌图标',
      await evalJs(`(() => {
        const link = document.querySelector('link[rel="icon"]');
        return !!link && (link.getAttribute('href') ?? '').includes('/brand-icon.svg');
      })()`),
    );
    check('卡片已渲染', (await evalJs('document.querySelectorAll("[aria-label^=\\"位置 1 的评测\\"]").length')) === 1);
    const mediaExpr = PASSWORD
      ? '[...document.images].some(i=>i.src.includes("/api/files/") && i.src.includes("ct=") && i.naturalWidth>0)'
      : '[...document.images].some(i=>i.src.includes("/api/files/") && i.naturalWidth>0)';
    check('媒体图片加载成功（鉴权实例带内容令牌）', await waitFor(mediaExpr));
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
    // 统计口径：3 条内容 / 2 条已评分；模型名 GPT-UI 与 gpt ui 合并为一组。
    // 平均分 4.5；平均耗时 (10+20+30)/3 = 20.0s（未评分那条也算）；
    // 总成本 0.1+0.2+0.3 = 0.6（同样不能漏掉未评分的条目）。
    const summaryText = await evalJs('document.body.innerText');
    check('汇总说明给出四项样本数', /内容 3 条/.test(summaryText) && /已评分 2 条/.test(summaryText) && /有效耗时 3 条/.test(summaryText) && /有效成本 3 条/.test(summaryText), summaryText.slice(0, 200));
    const gptCells = await evalJs(`(() => {
      const row = [...document.querySelectorAll('table tbody tr')].find((tr) => tr.innerText.includes('GPT-UI'));
      if (!row) return null;
      return [...row.querySelectorAll('td')].map((td) => td.innerText.replace(/\\s+/g, ' ').trim());
    })()`);
    check('模型名大小写/空格归一为一组', Array.isArray(gptCells), JSON.stringify(gptCells));
    check('组内内容 3 条 / 已评 2 条', gptCells?.[1] === '3' && gptCells?.[2] === '2', JSON.stringify(gptCells));
    check('平均分 4.5', gptCells?.[3] === '4.5', JSON.stringify(gptCells));
    check('平均耗时 20.0s 且样本 n=3（未评分条目计入）', gptCells?.[4] === '20.0s n=3', JSON.stringify(gptCells));
    check('总成本 $0.6000 且样本 n=3（未评分条目计入）', gptCells?.[5] === '$0.6000 n=3', JSON.stringify(gptCells));
    await evalJs('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("按评分排序"))?.click()');
    await sleep(900);
    check(
      '部分评分时按评分排序成功（最高分排到位置 1）',
      (await evalJs('document.querySelector("[aria-label^=\\"位置 1 的评测\\"]")?.innerText.trim()')) === '5',
    );
    check('排序后无接口错误提示', !(await evalJs('document.body.innerText.includes("排序数组")')));

    console.log('\n=== 顶部设置弹窗（居中 / 关闭按钮 / 遮罩关闭） ===');
    await evalJs(`document.querySelector('button[aria-label="标题设置"]')?.click()`);
    await sleep(350);
    check('标题设置弹窗打开', await evalJs(`!!document.querySelector('[data-settings-panel="title"]')`));
    check('设置弹窗带右上角关闭按钮', await evalJs(`!!document.querySelector('[data-settings-close]')`));
    const modalRect = await evalJs(`(() => {
      const el = document.querySelector('[data-settings-panel="title"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, vw: document.documentElement.clientWidth, vh: window.innerHeight };
    })()`);
    check(
      '设置弹窗居中显示',
      !!modalRect
        && Math.abs(modalRect.left + modalRect.width / 2 - modalRect.vw / 2) <= 12
        && Math.abs(modalRect.top + modalRect.height / 2 - modalRect.vh / 2) <= 2,
      JSON.stringify(modalRect),
    );
    const modalShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-settings-modal.png'), Buffer.from(modalShot.data, 'base64'));

    await evalJs(`[...document.querySelectorAll('[data-settings-panel="title"] button')].find((b) => b.textContent.trim() === '显示属性信息')?.click()`);
    await sleep(350);
    check(
      '修改开关后标题弹窗保持打开',
      await evalJs(`!!document.querySelector('[data-settings-panel="title"]')`),
    );
    check(
      '显示属性信息已即时关闭',
      (await evalJs(`[...document.querySelectorAll('[data-settings-panel="title"] button')].find((b) => b.textContent.includes('显示属性信息'))?.getAttribute('aria-checked')`)) === 'false',
    );

    await evalJs(`[...document.querySelectorAll('[data-settings-panel="title"] button')].find((b) => b.textContent.trim() === '32')?.click()`);
    await sleep(350);
    check(
      '连续修改字号后弹窗仍保持打开',
      await evalJs(`!!document.querySelector('[data-settings-panel="title"]')`),
    );
    check(
      '字号 32 已即时选中',
      (await evalJs(`[...document.querySelectorAll('[data-settings-panel="title"] button')].find((b) => b.textContent.trim() === '32')?.getAttribute('aria-pressed')`)) === 'true',
    );

    await evalJs(`document.querySelector('[data-settings-close]')?.click()`);
    await sleep(350);
    check('右上角关闭按钮可关闭弹窗', !(await evalJs(`!!document.querySelector('[data-settings-panel]')`)));

    await evalJs(`document.querySelector('button[aria-label="设置内容位数量与排列矩阵"]')?.click()`);
    await sleep(350);
    const layoutModal = await evalJs(`(() => {
      const el = document.querySelector('[data-settings-panel="layout"]');
      return el ? { width: el.getBoundingClientRect().width, title: document.body.innerText.includes('布局设置') } : null;
    })()`);
    check('布局设置也使用同一弹窗外壳', !!layoutModal && layoutModal.width >= 480 && layoutModal.title, JSON.stringify(layoutModal));
    await evalJs(`document.querySelector('[data-settings-close]')?.click()`);
    await sleep(300);

    await evalJs(`document.querySelector('button[aria-label="黑边填充设置"]')?.click()`);
    await sleep(350);
    check('填充设置弹窗打开', await evalJs(`!!document.querySelector('[data-settings-panel="fill"]')`));

    await evalJs(`[...document.querySelectorAll('[data-settings-panel="fill"] button')].find((b) => b.textContent.includes('模糊填充'))?.click()`);
    await sleep(300);
    check(
      '修改填充方式后填充弹窗保持打开',
      await evalJs(`!!document.querySelector('[data-settings-panel="fill"]')`),
    );
    check(
      '模糊填充已即时选中',
      (await evalJs(`[...document.querySelectorAll('[data-settings-panel="fill"] button')].find((b) => b.textContent.includes('模糊填充'))?.getAttribute('aria-pressed')`)) === 'true',
    );
    // 恢复默认填充，避免视频卡片多挂一层模糊背景 <video>
    await evalJs(`[...document.querySelectorAll('[data-settings-panel="fill"] button')].find((b) => b.textContent.includes('留黑边'))?.click()`);
    await sleep(250);

    await evalJs(`document.querySelector('[data-slot="dialog-overlay"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }))`);
    await sleep(350);
    check('点击弹窗四周遮罩空白处可关闭', !(await evalJs(`!!document.querySelector('[data-settings-panel]')`)));

    // 恢复默认，避免影响后续截图与移动端检查
    await evalJs(`document.querySelector('button[aria-label="标题设置"]')?.click()`);
    await sleep(250);
    await evalJs(`[...document.querySelectorAll('[data-settings-panel="title"] button')].find((b) => b.textContent.trim() === '显示属性信息')?.click()`);
    await evalJs(`[...document.querySelectorAll('[data-settings-panel="title"] button')].find((b) => b.textContent.trim() === '16')?.click()`);
    await sleep(300);
    await evalJs(`document.querySelector('[data-settings-close]')?.click()`);
    await sleep(250);

    await evalJs(`document.querySelector('button[aria-label="查看使用须知"]')?.click()`);
    await sleep(350);
    check(
      '使用须知列出横屏与竖屏录制尺寸',
      await evalJs(`(() => {
        const t = document.body.innerText;
        return t.includes('录制尺寸建议') && t.includes('1920×1080') && t.includes('1080×1920');
      })()`),
    );
    await evalJs(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '知道了')?.click()`);
    await sleep(250);

    check(
      '原有录屏与录制入口仍在',
      await evalJs(`!!document.querySelector('button[aria-label="录屏模式"]') && !!document.querySelector('button[aria-label="进入录制舞台"]')`),
    );
    await evalJs(`document.querySelector('button[aria-label="进入专注模式"]')?.click()`);
    await sleep(400);
    check(
      '纯图片项目不显示逐个视频控制',
      await evalJs(`!document.querySelector('button[aria-label="切换到逐个播放"]') && !document.querySelector('[data-focus-single]') && !document.querySelector('[data-single-counter]')`),
    );
    await evalJs(`document.querySelector('button[aria-label="退出专注模式"]')?.click()`);
    await sleep(300);

    const shot1 = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-desktop.png'), Buffer.from(shot1.data, 'base64'));

    console.log('\n=== 移动端 390×844 ===');
    await evalJs('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
    await load(`${BASE}/`, 390, 844, true);
    await evalJs(`document.querySelector('button[aria-label="标题设置"]')?.click()`);
    await sleep(400);
    const mobilePanel = await evalJs(`(() => {
      const el = document.querySelector('[data-settings-panel="title"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, vw: window.innerWidth, vh: window.innerHeight, height: r.height };
    })()`);
    check(
      '移动端设置弹窗完整落在视口内',
      !!mobilePanel && mobilePanel.left >= -0.5 && mobilePanel.right <= mobilePanel.vw + 0.5 && mobilePanel.width <= mobilePanel.vw && mobilePanel.height <= mobilePanel.vh,
      JSON.stringify(mobilePanel),
    );
    const mobileModalShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-settings-modal-mobile.png'), Buffer.from(mobileModalShot.data, 'base64'));    await evalJs(`document.querySelector('[data-settings-close]')?.click()`);
    await sleep(250);
    const overflow = await evalJs('document.documentElement.scrollWidth - window.innerWidth');
    check('无横向溢出', overflow <= 1, `scrollWidth 超出 ${overflow}px`);
    const shot2 = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-mobile.png'), Buffer.from(shot2.data, 'base64'));

    console.log('\n=== 专注模式：矩阵 / 逐个视频 ===');
    await api('DELETE', '/api/videos?all=1');
    const grow4 = await api('PATCH', '/api/videos/layout', { json: { count: 4, layout: 'auto' } });
    if (grow4.status !== 200) throw new Error(`扩容到 4 个位置失败：${grow4.status}`);
    for (let i = 0; i < 4; i += 1) {
      await uploadVideoFixture(i + 1, i);
      const titled = await api('PATCH', '/api/videos', {
        json: { slot: i, title: `模型 ${String.fromCharCode(65 + i)}` },
      });
      if (titled.status !== 200) throw new Error(`写入视频标题失败：${titled.status}`);
    }
    // 反转顺序：验证逐个队列严格跟随当前矩阵顺序（位置 1 应为模型 D）
    const manifest = await api('GET', '/api/videos');
    const videoSlots = (manifest.body?.slots ?? []).filter((s) => s.video);
    if (videoSlots.length !== 4) throw new Error(`测试视频数量不是 4：${videoSlots.length}`);
    const reversed = await api('PATCH', '/api/videos/reorder', {
      json: { order: videoSlots.map((s) => s.index).reverse() },
    });
    if (reversed.status !== 200) throw new Error(`反转视频顺序失败：${reversed.status}`);

    await load(`${BASE}/`, 1440, 900);
    check('四个视频已渲染', (await evalJs(`document.querySelectorAll('video[aria-label^="位置 "]').length`)) === 4);
    await evalJs(`document.querySelector('button[aria-label="进入专注模式"]')?.click()`);
    await sleep(600);
    check('专注模式默认矩阵', (await evalJs(`!document.querySelector('[data-focus-single]') && document.querySelectorAll('video[aria-label^="位置 "]').length`)) === 4);
    check('右下角有逐个播放入口且与上下按钮同形', await evalJs(`(() => {
      const target = document.querySelector('button[aria-label="切换到逐个播放"]');
      const buttons = [...document.querySelectorAll('[data-focus-buttons] button')];
      if (!target || buttons.length < 3) return false;
      return buttons.every((b) => {
        const r = b.getBoundingClientRect();
        return Math.abs(r.width - 44) < 1 && Math.abs(r.height - 44) < 1;
      });
    })()`));
    await evalJs(`document.querySelector('button[aria-label="从头循环播放"]')?.click()`);
    check(
      '矩阵模式四路视频可同步播放',
      await waitFor(`[...document.querySelectorAll('video[aria-label^="位置 "]')].every((v) => !v.paused)`),
    );
    const matrixShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-focus-matrix.png'), Buffer.from(matrixShot.data, 'base64'));

    await evalJs(`document.querySelector('button[aria-label="切换到逐个播放"]')?.click()`);
    await sleep(700);
    check('逐个模式预载窗口最多三个视频，仅一个当前视频', (await evalJs(`(() => {
      const all = [...document.querySelectorAll('[data-focus-single-video]')];
      return all.length <= 3
        && all.filter((v) => v.dataset.active === 'true').length === 1
        && all.every((v) => v.getAttribute('preload') === 'auto');
    })()`)));
    check('逐个模式序号为 1 / 4', (await evalJs(`document.querySelector('[data-single-counter]')?.textContent.trim()`)) === '1 / 4');
    check('首个视频遵循矩阵顺序（模型 D）', (await evalJs(`document.querySelector('[data-single-title]')?.textContent.trim()`)) === '模型 D');
    check(
      '进入逐个模式默认暂停，等用户手动播放',
      await evalJs(`(() => {
        const v = document.querySelector('[data-focus-single-video][data-active="true"]');
        return !!v && v.paused === true && v.ended === false && !!document.querySelector('button[aria-label="播放"]');
      })()`),
    );
    check(
      '画框左上角模型标识保留名称',
      await evalJs(`!!document.querySelector('[data-single-header] [data-single-title]')`),
    );
    check(
      '模型标识固定在画框左上角，白底黑字不透明',
      await evalJs(`(() => {
        const header = document.querySelector('[data-single-header]');
        const stage = document.querySelector('[data-single-stage]');
        if (!header || !stage) return false;
        const hr = header.getBoundingClientRect();
        const sr = stage.getBoundingClientRect();
        const hs = getComputedStyle(header);
        const ts = getComputedStyle(header.querySelector('[data-single-title]'));
        return !header.closest('[data-single-content]')
          && hr.x >= sr.x - 1 && hr.y >= sr.y - 1
          && hr.x - sr.x <= 20 && hr.y - sr.y <= 20
          && hs.backgroundColor === 'rgb(255, 255, 255)'
          && hs.opacity === '1'
          && ts.color === 'rgb(0, 0, 0)';
      })()`),
    );
    const layoutGeometry = await evalJs(`(() => {
      const rect = (el) => {
        const r = el?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom } : null;
      };
      return {
        video: rect(document.querySelector('[data-focus-single-video][data-active="true"]')),
        content: rect(document.querySelector('[data-single-content]')),
        stage: rect(document.querySelector('[data-single-stage]')),
        controls: rect(document.querySelector('[data-single-controls]')),
        header: rect(document.querySelector('[data-single-header]')),
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      };
    })()`);
    check(
      '逐个画框在视口内留边（不贴边、不出滚动条、高度接近吃满）',
      !!layoutGeometry.stage
        && layoutGeometry.stage.width <= layoutGeometry.innerWidth - 24
        && layoutGeometry.stage.height <= layoutGeometry.innerHeight - 120
        && layoutGeometry.stage.height >= layoutGeometry.innerHeight * 0.6
        && Math.abs(layoutGeometry.stage.width / layoutGeometry.stage.height - 16 / 9) < 0.02,
      JSON.stringify(layoutGeometry),
    );
    check(
      '逐个模式无纵向滚动条',
      (await evalJs('document.documentElement.scrollHeight - document.documentElement.clientHeight')) <= 1,
    );
    // 大屏回归：历史实现把画框宽度钳在 1280px，1920/4K 屏只能用到一部分宽度。
    // 现在宽度由「视口高度 × 画框比例」反推，1080p 下应明显超过 1280。
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await sleep(420);
    const bigGeometry = await evalJs(`(() => {
      const stage = document.querySelector('[data-single-stage]')?.getBoundingClientRect();
      const controls = document.querySelector('[data-single-controls]')?.getBoundingClientRect();
      return stage && controls
        ? { width: stage.width, height: stage.height, controlsBottom: controls.bottom, vw: window.innerWidth, vh: window.innerHeight,
            scroll: document.documentElement.scrollHeight - document.documentElement.clientHeight }
        : null;
    })()`);
    check(
      '1920×1080 下画框不再被 1280px 上限截断',
      !!bigGeometry && bigGeometry.width > 1400 && bigGeometry.width < bigGeometry.vw,
      JSON.stringify(bigGeometry),
    );
    check(
      '大屏下控制条仍在视口内、无滚动条',
      !!bigGeometry && bigGeometry.controlsBottom <= bigGeometry.vh + 1 && bigGeometry.scroll <= 1,
      JSON.stringify(bigGeometry),
    );
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    check(
      '模型标识固定在画框左上角，控制条在画框下方',
      !!layoutGeometry.stage
        && !!layoutGeometry.header
        && !!layoutGeometry.controls
        && layoutGeometry.header.x >= layoutGeometry.stage.x - 1
        && layoutGeometry.header.y >= layoutGeometry.stage.y - 1
        && layoutGeometry.header.x - layoutGeometry.stage.x <= 20
        && layoutGeometry.header.y - layoutGeometry.stage.y <= 20
        && layoutGeometry.controls.y >= layoutGeometry.stage.bottom - 1
        && layoutGeometry.controls.bottom <= layoutGeometry.innerHeight + 1,
      JSON.stringify(layoutGeometry),
    );
    check(
      '画框按项目比例固定，视频 contain 不裁切也不拉伸',
      await evalJs(`(() => {
        const v = document.querySelector('[data-focus-single-video][data-active="true"]');
        const stage = document.querySelector('[data-single-stage]');
        const sr = stage?.getBoundingClientRect();
        return document.querySelector('[data-single-fit]')?.dataset.singleFit === 'fit'
          && !!v && v.className.includes('object-contain')
          && !v.className.includes('transition-opacity')
          && !!sr && sr.width > 0 && sr.height > 0
          && Math.abs(sr.width / sr.height - 16 / 9) < 0.03;
      })()`),
    );
    check(
      '视频画面居中在固定画框内，不撑破画框',
      !!layoutGeometry.video
        && !!layoutGeometry.stage
        && layoutGeometry.video.width <= layoutGeometry.stage.width + 1
        && layoutGeometry.video.height <= layoutGeometry.stage.height + 1
        && layoutGeometry.video.x >= layoutGeometry.stage.x - 1
        && layoutGeometry.video.y >= layoutGeometry.stage.y - 1,
      JSON.stringify(layoutGeometry),
    );
    const openMotionMenu = async () => {
      await clickElement('[data-single-motion-toggle]');
      await sleep(220);
    };
    const chooseMotion = async (value) => {
      await clickElement(`[data-single-motion-option="${value}"]`);
      await sleep(320);
    };
    const setMotionSpeed = async (key, code, virtualKeyCode) => {
      await evalJs(`document.querySelector('[data-single-motion-speed]')?.focus()`);
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        code,
        windowsVirtualKeyCode: virtualKeyCode,
        nativeVirtualKeyCode: virtualKeyCode,
      });
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        code,
        windowsVirtualKeyCode: virtualKeyCode,
        nativeVirtualKeyCode: virtualKeyCode,
      });
      await sleep(220);
    };
    check('切换动效默认开启为横向滑入', (await evalJs(`document.querySelector('[data-single-stage]')?.dataset.singleMotion`)) === 'slide-x');
    await openMotionMenu();
    check(
      '动效下拉菜单列出多种效果',
      (await evalJs(`document.querySelectorAll('[data-single-motion-option]').length`)) >= 4,
    );
    const motionShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-focus-motion-menu.png'), Buffer.from(motionShot.data, 'base64'));
    await chooseMotion('slide-y');
    check('切换动效可切到纵向滑入', (await evalJs(`document.querySelector('[data-single-stage]')?.dataset.singleMotion`)) === 'slide-y');
    await openMotionMenu();
    await chooseMotion('zoom');
    check('切换动效可切到缩放', (await evalJs(`document.querySelector('[data-single-stage]')?.dataset.singleMotion`)) === 'zoom');
    await openMotionMenu();
    await chooseMotion('off');
    check('切换动效可关闭', (await evalJs(`document.querySelector('[data-single-stage]')?.dataset.singleMotion`)) === 'off');
    await openMotionMenu();
    await chooseMotion('slide-x');
    check('切换动效可重新开启横向滑入', (await evalJs(`document.querySelector('[data-single-stage]')?.dataset.singleMotion`)) === 'slide-x');
    await clickElement('[data-single-motion-speed-toggle]');
    await sleep(220);
    check(
      '动效速度滑块打开',
      await evalJs(`!!document.querySelector('[data-single-motion-speed-panel]') && !!document.querySelector('[data-single-motion-speed]')`),
    );
    check(
      '动效速度默认 0.75 倍',
      (await evalJs(`document.querySelector('[data-single-stage]')?.dataset.singleMotionSpeed`)) === '0.75',
    );
    await setMotionSpeed('Home', 'Home', 36);
    check(
      '动效速度可调到 0.5 倍',
      (await evalJs(`document.querySelector('[data-single-stage]')?.dataset.singleMotionSpeed`)) === '0.5',
    );
    const speedShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-focus-motion-speed.png'), Buffer.from(speedShot.data, 'base64'));
    await clickElement('[data-single-motion-speed-toggle]');
    await sleep(180);
    await clickElement('[aria-label="下一个视频"]');
    await sleep(60);
    const slowDuration = await evalJs(`(() => {
      const el = document.querySelector('[data-single-content-anim]');
      const animation = el?.getAnimations?.()[0];
      return animation?.effect?.getTiming().duration ?? null;
    })()`);
    check(
      '0.5 倍速时切换动画约 920ms',
      typeof slowDuration === 'number' && slowDuration >= 850,
      String(slowDuration),
    );
    await clickElement('[aria-label="上一个视频"]');
    await sleep(1000);
    await clickElement('[data-single-motion-speed-toggle]');
    await sleep(180);
    await setMotionSpeed('ArrowRight', 'ArrowRight', 39);
    await clickElement('[data-single-motion-speed-toggle]');
    await sleep(180);
    await evalJs(`document.querySelector('button[aria-label="播放"]')?.click()`);
    check(
      '手动点击播放可开始',
      await waitFor(`(() => { const v = document.querySelector('[data-focus-single-video][data-active="true"]'); return !!v && !v.paused; })()`),
    );
    await evalJs(`document.querySelector('button[aria-label="暂停"]')?.click()`);
    check('手动暂停可停住', await waitFor(`document.querySelector('[data-focus-single-video][data-active="true"]')?.paused === true`));
    await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true })); true`);
    check(
      '空格可开始播放',
      await waitFor(`(() => { const v = document.querySelector('[data-focus-single-video][data-active="true"]'); return !!v && !v.paused; })()`),
    );
    await evalJs(`document.querySelector('button[aria-label="暂停"]')?.click()`);
    await waitFor(`document.querySelector('[data-focus-single-video][data-active="true"]')?.paused === true`);

    // 模拟浏览器拒绝播放：点击播放后验证提示与点击恢复
    await evalJs(`(() => {
      window.__ocOrigPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
      };
      return true;
    })()`);
    await evalJs(`document.querySelector('button[aria-label="播放"]')?.click()`);
    check('播放被拦截时显示点击提示', await waitFor(`document.body.innerText.includes('浏览器已阻止自动播放')`));
    await evalJs(`HTMLMediaElement.prototype.play = window.__ocOrigPlay; delete window.__ocOrigPlay; true`);
    await evalJs(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '点击播放')?.click()`);
    check(
      '点击提示后视频恢复播放',
      await waitFor(`(() => { const v = document.querySelector('[data-focus-single-video][data-active="true"]'); return !!v && !v.paused; })()`),
    );
    const srcInfo = await evalJs(`(() => {
      const v = document.querySelector('[data-focus-single-video][data-active="true"]');
      return v ? { src: v.currentSrc, width: v.videoWidth, height: v.videoHeight } : null;
    })()`);
    check(
      '逐个模式直连原始视频文件',
      !!srcInfo && srcInfo.src.includes('/api/files/') && !srcInfo.src.startsWith('blob:') && srcInfo.width === 640 && srcInfo.height === 360,
      JSON.stringify(srcInfo),
    );

    await evalJs(`(() => { const v = document.querySelector('[data-focus-single-video][data-active="true"]'); v.currentTime = Math.max(0, v.duration - 0.06); void v.play(); return true; })()`);
    check(
      '播放结束后自动切到第二个',
      await waitFor(`document.querySelector('[data-single-counter]')?.textContent.trim().startsWith('2 / 4')`),
    );
    check('自动切换后标题同步（模型 C）', (await evalJs(`document.querySelector('[data-single-title]')?.textContent.trim()`)) === '模型 C');
    check('自动切换后没有转圈加载', await evalJs(`!document.querySelector('[data-focus-single] .animate-spin')`));
    const switchedGeometry = await evalJs(`(() => {
      const rect = (el) => {
        const r = el?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom } : null;
      };
      return {
        stage: rect(document.querySelector('[data-single-stage]')),
        controls: rect(document.querySelector('[data-single-controls]')),
        header: rect(document.querySelector('[data-single-header]')),
      };
    })()`);
    check(
      '切换视频后画框尺寸不变',
      !!layoutGeometry.stage && !!switchedGeometry.stage
        && Math.abs(layoutGeometry.stage.width - switchedGeometry.stage.width) < 1
        && Math.abs(layoutGeometry.stage.height - switchedGeometry.stage.height) < 1
        && Math.abs(layoutGeometry.stage.y - switchedGeometry.stage.y) < 1,
      JSON.stringify({ before: layoutGeometry.stage, after: switchedGeometry.stage }),
    );
    check(
      '切换视频后底部操作条位置不变',
      !!layoutGeometry.controls && !!switchedGeometry.controls
        && Math.abs(layoutGeometry.controls.y - switchedGeometry.controls.y) < 1
        && Math.abs(layoutGeometry.controls.bottom - switchedGeometry.controls.bottom) < 1,
      JSON.stringify({ before: layoutGeometry.controls, after: switchedGeometry.controls }),
    );
    check(
      '切换视频后模型标识固定在画框左上角',
      !!layoutGeometry.header && !!switchedGeometry.header
        && Math.abs(layoutGeometry.header.x - switchedGeometry.header.x) < 1
        && Math.abs(layoutGeometry.header.y - switchedGeometry.header.y) < 1,
      JSON.stringify({ before: layoutGeometry.header, after: switchedGeometry.header }),
    );

    await evalJs(`document.querySelector('button[aria-label="下一个视频"]')?.click()`);
    check(
      '手动下一个切到 3 / 4',
      await waitFor(`document.querySelector('[data-single-counter]')?.textContent.trim().startsWith('3 / 4')`),
    );
    check('手动切换后没有转圈加载', await evalJs(`!document.querySelector('[data-focus-single] .animate-spin')`));
    await evalJs(`document.querySelector('button[aria-label="自动播放已开启，点击关闭"]')?.click()`);
    await sleep(250);
    check('自动播放可关闭', await evalJs(`!!document.querySelector('button[aria-label="自动播放已关闭，点击开启"]')`));
    check(
      '暂停按钮已出现',
      await waitFor(`!!document.querySelector('button[aria-label="暂停"]')`),
    );
    await evalJs(`document.querySelector('button[aria-label="暂停"]')?.click()`);
    check('暂停按钮生效', await waitFor(`document.querySelector('[data-focus-single-video][data-active="true"]')?.paused === true`));
    await evalJs(`document.querySelector('button[aria-label="播放"]')?.click()`);
    check(
      '继续播放生效',
      await waitFor(`document.querySelector('[data-focus-single-video][data-active="true"]')?.paused === false`),
    );

    await evalJs(`(() => { const v = document.querySelector('[data-focus-single-video][data-active="true"]'); v.currentTime = Math.max(0, v.duration - 0.06); void v.play(); return true; })()`);
    await sleep(1200);
    check('关闭自动播放后停在当前视频', (await evalJs(`document.querySelector('[data-single-counter]')?.textContent.trim()`)) === '3 / 4');
    check('关闭自动播放后最后一帧暂停', await evalJs(`document.querySelector('[data-focus-single-video][data-active="true"]')?.paused === true`));

    await evalJs(`document.querySelector('button[aria-label="上一个视频"]')?.click()`);
    check(
      '手动上一个切到 2 / 4',
      await waitFor(`document.querySelector('[data-single-counter]')?.textContent.trim().startsWith('2 / 4')`),
    );
    await evalJs(`document.querySelector('button[aria-label="下一个视频"]')?.click()`);
    check(
      '再次下一个回到 3 / 4',
      await waitFor(`document.querySelector('[data-single-counter]')?.textContent.trim().startsWith('3 / 4')`),
    );
    await evalJs(`document.querySelector('button[aria-label="自动播放已关闭，点击开启"]')?.click()`);
    await sleep(200);
    check('自动播放可重新开启', await evalJs(`!!document.querySelector('button[aria-label="自动播放已开启，点击关闭"]')`));

    await evalJs(`document.querySelector('button[aria-label="下一个视频"]')?.click()`);
    check(
      '手动切到最后一个 4 / 4',
      await waitFor(`document.querySelector('[data-single-counter]')?.textContent.trim().startsWith('4 / 4')`),
    );
    await evalJs(`(() => { const v = document.querySelector('[data-focus-single-video][data-active="true"]'); v.currentTime = Math.max(0, v.duration - 0.06); void v.play(); return true; })()`);
    const lastEnded = await waitFor(`document.querySelector('[data-focus-single-video][data-active="true"]')?.ended === true`, 5000);
    await sleep(150);
    check('最后一个播完不循环回第一个', (await evalJs(`document.querySelector('[data-single-counter]')?.textContent.trim()`)) === '4 / 4');
    check('最后一个播完停留在结束帧', lastEnded);
    check('最后一个结束提示正确', await waitFor(`document.body.innerText.includes('停留在最后一个视频')`, 2000));

    await evalJs(`document.querySelector('button[aria-label="返回矩阵模式"]')?.click()`);
    check(
      '可返回矩阵模式',
      await waitFor(`!document.querySelector('[data-focus-single]') && document.querySelectorAll('video[aria-label^="位置 "]').length === 4`),
    );
    await evalJs(`document.querySelector('button[aria-label="切换到逐个播放"]')?.click()`);
    check(
      '重新进入逐个模式从第一个开始',
      await waitFor(`document.querySelector('[data-single-counter]')?.textContent.trim() === '1 / 4'`),
    );
    check(
      '重新进入逐个模式仍默认暂停',
      await evalJs(`(() => {
        const v = document.querySelector('[data-focus-single-video][data-active="true"]');
        return !!v && v.paused === true && !!document.querySelector('button[aria-label="播放"]');
      })()`),
    );
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 760, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    check(
      '浏览器窗口缩放后控制条仍紧贴画框下方',
      await evalJs(`(() => {
        const r = (el) => el?.getBoundingClientRect();
        const stage = r(document.querySelector('[data-single-stage]'));
        const controls = r(document.querySelector('[data-single-controls]'));
        return !!stage && !!controls
          && stage.width <= window.innerWidth - 20
          && Math.abs(stage.width / stage.height - 16 / 9) < 0.02
          && controls.y >= stage.bottom - 1
          && controls.bottom <= window.innerHeight + 1;
      })()`),
    );
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    const singleShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-focus-single.png'), Buffer.from(singleShot.data, 'base64'));
    await evalJs(`document.querySelector('button[aria-label="退出专注模式"]')?.click()`);
    check('退出专注模式回到工作台', await waitFor(`!!document.querySelector('header') && !document.querySelector('[data-focus-single]')`));

    await load(`${BASE}/`, 390, 844);
    await evalJs(`document.querySelector('button[aria-label="进入专注模式"]')?.click()`);
    await sleep(500);
    await evalJs(`document.querySelector('button[aria-label="切换到逐个播放"]')?.click()`);
    check(
      '移动端逐个模式可用',
      await waitFor(`!!document.querySelector('[data-focus-single]') && document.querySelectorAll('[data-focus-single-video][data-active="true"]').length === 1`),
    );
    const mobileControls = await evalJs(`(() => {
      const bar = document.querySelector('[data-single-controls]');
      const speed = document.querySelector('[data-single-motion-speed-toggle]');
      const br = bar?.getBoundingClientRect();
      const sr = speed?.getBoundingClientRect();
      return {
        bar: br ? { left: br.left, right: br.right, width: br.width, clientWidth: bar.clientWidth, scrollWidth: bar.scrollWidth } : null,
        speed: sr ? { left: sr.left, right: sr.right, width: sr.width } : null,
        vw: window.innerWidth,
      };
    })()`);
    console.log('移动端控制条：', mobileControls);
    check(
      '移动端动效速度按钮完整可见',
      !!mobileControls.speed && mobileControls.speed.left >= -0.5 && mobileControls.speed.right <= mobileControls.vw + 0.5,
      JSON.stringify(mobileControls),
    );
    check(
      '移动端逐个模式无横向溢出',
      (await evalJs('document.documentElement.scrollWidth - window.innerWidth')) <= 1,
    );
    const mobileSingleShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fsp.writeFile(path.join(OUT_DIR, 'ui-focus-single-mobile.png'), Buffer.from(mobileSingleShot.data, 'base64'));
    await evalJs(`document.querySelector('button[aria-label="退出专注模式"]')?.click()`);
    await sleep(250);

    ws.close();
    console.log(`\n截图：${OUT_DIR}\\ui-desktop.png / ui-mobile.png / ui-focus-matrix.png / ui-focus-single.png / ui-focus-single-mobile.png`);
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
