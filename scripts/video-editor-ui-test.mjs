#!/usr/bin/env node
/* 临时剪辑工作台 UI 冒烟：CDP + Edge，不引入 Playwright。 */
import { spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const BASE = (process.argv[2] ?? 'http://127.0.0.1:3210').replace(/\/$/, '');
const PROJECT = process.argv[3] ?? process.env.OMNI_EDIT_UI_PROJECT ?? 'test-edit';
const EDGE =
  process.env.EDGE_PATH ??
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9334;
const OUT = path.join(process.cwd(), 'scripts', 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`CDP timeout: ${method}`));
      }, 20000);
    });
  }
}

async function waitPort() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return r.json();
    } catch {}
    await sleep(250);
  }
  throw new Error('browser port not ready');
}

async function main() {
  await fsp.mkdir(OUT, { recursive: true });
  const profile = await fsp.mkdtemp(path.join(os.tmpdir(), 'omni-edit-ui-'));
  const browser = spawn(EDGE, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-gpu',
    '--autoplay-policy=no-user-gesture-required',
    '--hide-scrollbars',
    '--window-size=1440,1000',
    'about:blank',
  ], { stdio: 'ignore' });
  let passed = 0;
  const failures = [];
  const check = (name, ok, detail = '') => {
    if (ok) {
      passed += 1;
      console.log(`✅ ${name}`);
    } else {
      failures.push(name);
      console.log(`❌ ${name}${detail ? ` — ${detail}` : ''}`);
    }
  };
  try {
    await waitPort();
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    const cdp = new Cdp(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    const evalJs = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
      return result.result.value;
    };
    const waitFor = async (expression, timeout = 12000) => {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (await evalJs(expression)) return true;
        await sleep(200);
      }
      return false;
    };
    const shot = async (name) => {
      const data = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await fsp.writeFile(path.join(OUT, name), Buffer.from(data.data, 'base64'));
    };

    await cdp.send('Page.navigate', { url: `${BASE}/` });
    await sleep(1000);
    await evalJs(`localStorage.setItem('omnicompare:project', ${JSON.stringify(PROJECT)}); location.reload(); true`);
    await sleep(1800);
    check('首页加载', await waitFor(`!!document.querySelector('header')`));
    check('测试项目有 4 个视频', await waitFor(`document.querySelectorAll('video[aria-label^="位置 "]').length === 4`));

    await evalJs(`document.querySelector('button[aria-label="进入专注模式"]')?.click()`);
    await sleep(500);
    check('进入专注模式', await waitFor(`!!document.querySelector('[data-focus-buttons]')`));
    check('剪辑入口存在', await evalJs(`!!document.querySelector('button[aria-label="打开视频剪辑工作台"]')`));
    await evalJs(`document.querySelector('button[aria-label="打开视频剪辑工作台"]')?.click()`);
    check('剪辑工作台打开', await waitFor(`document.body.innerText.includes('剪辑工作台')`));
    check('片段列表 4 条', await waitFor(`document.querySelectorAll('aside input[type="number"]').length >= 8`));
    check('预览与时间轴存在', await evalJs(`!!document.querySelector('main .aspect-video') && document.body.innerText.includes('片头')`));
    check('导出按钮存在', await evalJs(`[...document.querySelectorAll('button')].some(b=>b.innerText.includes('导出完整视频') || b.innerText.includes('再次导出'))`));
    // 写入唯一主题，验证自动保存 + 关闭重开后的持久化（不依赖上一次运行留下的文案）
    const topic = `UI 持久化 ${Date.now()}`;
    await evalJs(`(() => { const el = document.querySelector('aside textarea'); if (!el) return false; const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; setter.call(el, ${JSON.stringify(topic)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(1200);
    check('片头主题已写入', await evalJs(`document.querySelector('aside textarea')?.value === ${JSON.stringify(topic)}`));
    await shot('ui-video-editor-desktop.png');

    // 播放预览：时间码从 0:00 前进
    await evalJs(`([...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='播放'))?.click()`);
    await sleep(1200);
    const code = await evalJs(`document.querySelector('main .font-mono')?.innerText || ''`);
    check('预览播放时间前进', !code.startsWith('0:00 /'), code);
    await evalJs(`([...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='暂停'))?.click()`);

    // 导出到完成（已有历史任务时按钮文案为「再次导出」）
    await evalJs(`([...document.querySelectorAll('button')].find(b=>b.innerText.includes('导出完整视频') || b.innerText.includes('再次导出')))?.click()`);
    check('导出任务启动', await waitFor(`document.body.innerText.includes('正在合成') || document.body.innerText.includes('等待导出') || document.body.innerText.includes('导出完成')`, 10000));
    check('导出完成并出现下载', await waitFor(`document.body.innerText.includes('导出完成') && [...document.querySelectorAll('a')].some(a=>a.innerText.includes('下载 MP4'))`, 90000));
    const resultText = await evalJs(`[...document.querySelectorAll('aside')].map(e=>e.innerText).join('\\n')`);
    check('导出显示分辨率/时长/大小', resultText.includes('1920×1080') && /\d+:\d{2}/.test(resultText) && /MB|KB|GB/.test(resultText));
    await shot('ui-video-editor-export.png');

    // 关闭再打开：配置持久化（主题）
    await evalJs(`([...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='关闭'))?.click()`);
    check('关闭回到专注模式', await waitFor(`!document.body.innerText.includes('剪辑工作台') && !!document.querySelector('[data-focus-buttons]')`));
    await evalJs(`document.querySelector('button[aria-label="打开视频剪辑工作台"]')?.click()`);
    check('重新打开配置仍在', await waitFor(`document.querySelector('aside textarea')?.value === ${JSON.stringify(topic)}`, 10000));

    // 移动端布局
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await sleep(600);
    const overflow = await evalJs(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    check('移动端无横向溢出', overflow <= 1, `overflow=${overflow}`);
    await shot('ui-video-editor-mobile.png');
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    console.log(`\n通过 ${passed} 项，失败 ${failures.length} 项`);
    if (failures.length) process.exitCode = 1;
  } finally {
    browser.kill();
  }
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
