#!/usr/bin/env node
/**
 * 访问控制（OMNI_ACCESS_PASSWORD）集成测试
 *
 * 必须在「启用鉴权」的实例上运行，例如：
 *   OMNI_ACCESS_PASSWORD=test-pass-12345 OMNI_DATA_DIR=/tmp/omni-auth PORT=3101 node .next/standalone/server.js
 *   node scripts/api-auth-test.mjs http://localhost:3101 'test-pass-12345'
 *
 * 覆盖：
 * - 未登录时页面重定向、业务 API 401（读写都拦）
 * - 登录失败/成功、Cookie 安全属性、登出
 * - 跨站 Origin 的写请求被 403
 * - 登录失败限流（429）：按 OMNI_TRUST_PROXY 分为「全局单桶」与「按真实 IP」两种模式
 * - 转发头伪造：轮换 X-Forwarded-For 不能换出新桶
 * - 内容令牌只读边界：不能调用写接口、不能读业务 API
 * - 公开端点：/api 健康检查、/api/files 内容直链（能力 URL）
 * - 未授权上传在解析 multipart 之前就被拒绝
 *
 * 限流用例需要知道服务端配置：`--trust-proxy=<层数>`（默认 0，与服务端默认一致）。
 * 反向代理部署请同时给服务端设 OMNI_TRUST_PROXY=1 并传 `--trust-proxy=1`。
 */
const BASE = (process.argv[2] ?? 'http://localhost:3001').replace(/\/$/, '');
const PASSWORD = process.argv[3] ?? process.env.OMNI_ACCESS_PASSWORD ?? '';
const TRUST_HOPS = (() => {
  const arg = process.argv.find((a) => a.startsWith('--trust-proxy='));
  const n = Number(arg?.split('=')[1] ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
})();
import { strToU8, zipSync } from 'fflate';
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
function section(title) {
  console.log(`\n=== ${title} ===`);
}

async function req(method, p, { json, body, headers = {}, cookie } = {}) {
  const init = { method, redirect: 'manual', headers: { ...headers } };
  if (cookie) init.headers.cookie = cookie;
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (body) {
    init.body = body;
  }
  const res = await fetch(`${BASE}${p}`, init);
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

async function main() {
  console.log(`OmniCompare 鉴权测试 → ${BASE}\n`);
  if (!PASSWORD) {
    console.error('缺少访问密码：node scripts/api-auth-test.mjs <BASE_URL> <PASSWORD>');
    process.exit(2);
  }

  const status = await req('GET', '/api/auth/status');
  if (!status.body?.enabled) {
    console.error('目标实例未启用鉴权（OMNI_ACCESS_PASSWORD 为空），无法执行本测试');
    process.exit(2);
  }

  section('未登录：页面与 API 都应被拒绝');
  {
    const page = await req('GET', '/');
    check('首页 3xx 重定向', page.status >= 300 && page.status < 400, `实际 ${page.status}`);
    check('重定向到 /login', String(page.headers.get('location') ?? '').includes('/login'));

    const list = await req('GET', '/api/projects');
    check('GET /api/projects → 401', list.status === 401, `实际 ${list.status}`);

    const create = await req('POST', '/api/projects', { json: { name: '匿名项目' } });
    check('POST /api/projects → 401', create.status === 401, `实际 ${create.status}`);

    const del = await req('DELETE', '/api/videos?slot=0');
    check('DELETE /api/videos → 401', del.status === 401, `实际 ${del.status}`);

    // 关键：未授权上传必须在解析 multipart 之前被拒（否则可被用来消耗内存/磁盘）
    const fd = new FormData();
    fd.append('file', new Blob([Buffer.from('x')], { type: 'image/png' }), 'x.png');
    fd.append('slot', '0');
    const up = await req('POST', '/api/videos/upload', { body: fd });
    check('未授权上传 → 401', up.status === 401, `实际 ${up.status}`);
  }

  section('公开端点（有意不鉴权）');
  {
    const health = await req('GET', '/api');
    check('/api 健康检查 200', health.status === 200, `实际 ${health.status}`);
    const loginPage = await req('GET', '/login');
    check('/login 页面可访问', loginPage.status === 200, `实际 ${loginPage.status}`);

    // 开放重定向：next 只允许站内路径。RSC 路由状态里会保留原始 URL，
    // 因此断言序列化给 LoginForm 的 next 属性，而不是整页文本。
    const bad1 = await req('GET', '/login?next=%2F%2Fevil.example');
    check(
      '拒绝协议相对 next（//evil）',
      String(bad1.body).includes('\\"next\\":\\"/\\"') && !String(bad1.body).includes('\\"next\\":\\"//'),
    );
    const bad2 = await req('GET', '/login?next=%2F%5Cevil.example');
    check(
      '拒绝反斜杠变体 next（/\\evil）',
      String(bad2.body).includes('\\"next\\":\\"/\\"') && !String(bad2.body).includes('\\"next\\":\\"//'),
    );
  }

  section('登录：错误密码 / 正确密码');
  let cookie = '';
  let contentToken = '';
  {
    const wrong = await req('POST', '/api/auth/login', { json: { password: 'definitely-wrong' } });
    check('错误密码 401', wrong.status === 401, `实际 ${wrong.status}`);

    const ok = await req('POST', '/api/auth/login', { json: { password: PASSWORD } });
    check('正确密码 200', ok.status === 200, `实际 ${ok.status}`);
    const setCookie = ok.headers.getSetCookie?.() ?? [];
    const raw = setCookie.find((c) => c.startsWith('omnicompare_session=')) ?? ok.headers.get('set-cookie') ?? '';
    check('下发会话 Cookie', raw.includes('omnicompare_session='), raw);
    check('Cookie 为 HttpOnly', /HttpOnly/i.test(raw), raw);
    check('Cookie SameSite=Lax', /SameSite=lax/i.test(raw), raw);
    check('Cookie Path=/', /Path=\//.test(raw), raw);
    cookie = raw.split(';')[0];

    const rawContent = setCookie.find((c) => c.startsWith('omnicompare_content=')) ?? '';
    check('下发内容只读令牌 Cookie', rawContent.includes('omnicompare_content='), rawContent || setCookie.join(' | '));
    check('内容令牌不是 HttpOnly（供前端拼 URL）', rawContent.length > 0 && !/HttpOnly/i.test(rawContent), rawContent);
    contentToken = decodeURIComponent(rawContent.slice(rawContent.indexOf('=') + 1).split(';')[0] || '');

    const authed = await req('GET', '/api/projects', { cookie });
    check('携带 Cookie 可访问受保护 API', authed.status === 200, `实际 ${authed.status}`);

    const pageAuthed = await req('GET', '/', { cookie });
    check('携带 Cookie 首页正常渲染', pageAuthed.status === 200, `实际 ${pageAuthed.status}`);
  }

  section('内容访问控制：文件与资源包');
  {
    // 先上传一张图，验证 /api/files 的三条路径：无凭证 401 / 会话 Cookie 200 / URL 令牌 200
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nH0AAAAASUVORK5CYII=',
      'base64',
    );
    const imgFd = new FormData();
    imgFd.append('file', new Blob([png], { type: 'image/png' }), 'auth.png');
    imgFd.append('slot', '0');
    const imgUp = await req('POST', '/api/videos/upload', { body: imgFd, cookie });
    check('登录后可上传内容', imgUp.status === 200, `实际 ${imgUp.status}`);
    const imageName = imgUp.body?.slots?.[0]?.image?.filename;

    if (imageName) {
      const anonymous = await req('GET', `/api/files/${encodeURIComponent(imageName)}`);
      check('无凭证读取文件 → 401', anonymous.status === 401, `实际 ${anonymous.status}`);
      const viaSession = await req('GET', `/api/files/${encodeURIComponent(imageName)}`, { cookie });
      check('会话 Cookie 读取文件 → 200', viaSession.status === 200, `实际 ${viaSession.status}`);
      const viaToken = await req(
        'GET',
        `/api/files/${encodeURIComponent(imageName)}?ct=${encodeURIComponent(contentToken)}`,
      );
      check('URL 内容令牌读取文件 → 200', viaToken.status === 200, `实际 ${viaToken.status}`);
      check(
        '普通媒体响应禁止 Referrer 泄露内容令牌',
        /no-referrer/.test(viaToken.headers.get('referrer-policy') ?? ''),
        viaToken.headers.get('referrer-policy') ?? '(空)',
      );
      const ranged = await req(
        'GET',
        `/api/files/${encodeURIComponent(imageName)}?ct=${encodeURIComponent(contentToken)}`,
        { headers: { Range: 'bytes=0-3' } },
      );
      check('内容令牌 + Range → 206', ranged.status === 206, `实际 ${ranged.status}`);
      const badToken = await req(
        'GET',
        `/api/files/${encodeURIComponent(imageName)}?ct=forged`,
      );
      check('伪造内容令牌 → 401', badToken.status === 401, `实际 ${badToken.status}`);
    } else {
      check('上传响应包含图片文件名', false, JSON.stringify(imgUp.body).slice(0, 200));
    }

    // zip 资源包：包内相对资源必须继承 /_c/<token>/ 前缀
    const unknownBundle = await req(
      'GET',
      '/api/bundles/00000000-0000-4000-8000-000000000000.html/index.html',
    );
    check('未授权探测不存在的资源包 → 401（不泄露存在性）', unknownBundle.status === 401, `实际 ${unknownBundle.status}`);

    const zip = zipSync({
      'index.html': strToU8('<html><body>auth bundle</body></html>'),
      'style.css': strToU8('body{color:green}'),
    });
    const zipFd = new FormData();
    zipFd.append('file', new Blob([zip], { type: 'application/zip' }), 'auth-bundle.zip');
    zipFd.append('slot', '0');
    const zipUp = await req('POST', '/api/videos/upload', { body: zipFd, cookie });
    const bundleName = zipUp.body?.slots?.[0]?.html?.filename;
    check('登录后可上传资源包', zipUp.status === 200 && !!bundleName, `实际 ${zipUp.status}`);

    if (bundleName) {
      const base = `/api/bundles/${encodeURIComponent(bundleName)}`;
      const plain = await req('GET', `${base}/index.html`);
      check('无令牌访问资源包 → 401', plain.status === 401, `实际 ${plain.status}`);
      const signed = await req(
        'GET',
        `${base}/_c/${encodeURIComponent(contentToken)}/index.html`,
      );
      check('路径令牌访问资源包入口 → 200', signed.status === 200, `实际 ${signed.status}`);
      check(
        '资源包入口禁止 Referrer 泄露令牌',
        /no-referrer/.test(signed.headers.get('referrer-policy') ?? ''),
        signed.headers.get('referrer-policy') ?? '(空)',
      );
      const asset = await req(
        'GET',
        `${base}/_c/${encodeURIComponent(contentToken)}/style.css`,
      );
      check('路径令牌访问包内资源 → 200', asset.status === 200, `实际 ${asset.status}`);
      const forged = await req('GET', `${base}/_c/forged/index.html`);
      check('伪造路径令牌 → 401', forged.status === 401, `实际 ${forged.status}`);
    }

    await req('DELETE', '/api/videos?all=1', { cookie });
  }

  section('CSRF：跨站 Origin 的写请求');
  {
    const r = await req('POST', '/api/projects', {
      cookie,
      json: { name: 'csrf' },
      headers: { Origin: 'https://evil.example' },
    });
    check('跨站 Origin 写请求 → 403', r.status === 403, `实际 ${r.status}`);

    const same = await req('POST', '/api/projects', {
      cookie,
      json: { name: `csrf-ok-${Date.now().toString(36)}` },
      headers: { Origin: BASE },
    });
    check('同源写请求正常', same.status === 201, `实际 ${same.status}`);
    if (same.status === 201 && same.body?.id) {
      await req('DELETE', `/api/projects/${encodeURIComponent(same.body.id)}`, { cookie });
    }
  }

  section('内容令牌的只读边界');
  {
    const onlyContent = `omnicompare_content=${encodeURIComponent(contentToken)}`;
    const read = await req('GET', '/api/projects', { cookie: onlyContent });
    check('内容令牌不能读业务 API（/api/projects）', read.status === 401, `实际 ${read.status}`);
    const write = await req('PATCH', '/api/videos/layout', {
      cookie: onlyContent,
      json: { count: 2, layout: 'auto' },
    });
    check('内容令牌不能调用写接口', write.status === 401, `实际 ${write.status}`);
    const upload = await req('POST', '/api/videos/upload', { cookie: onlyContent });
    check('内容令牌不能上传', upload.status === 401, `实际 ${upload.status}`);
    const badSession = await req('GET', '/api/projects', {
      cookie: `omnicompare_session=${encodeURIComponent(contentToken)}`,
    });
    check('内容令牌冒充会话 Cookie 无效', badSession.status === 401, `实际 ${badSession.status}`);
  }

  section('登录失败限流');
  {
    // 统一构造 XFF：真实对端固定，左侧可插入伪造段、右侧补齐「外层代理」段。
    // 服务端取的是「倒数第 N 段」（N = 可信代理层数），因此可以用同一份请求
    // 同时验证「按真实 IP 分桶」和「左侧伪造段被忽略」。
    const xff = (real, spoof) =>
      [...(spoof ? [spoof] : []), real, ...Array.from({ length: Math.max(0, TRUST_HOPS - 1) }, (_, i) => `192.0.2.${i + 1}`)].join(', ');

    const clientA = '203.0.113.77';
    const rotated = [];
    for (let i = 0; i < 9; i += 1) {
      rotated.push(await req('POST', '/api/auth/login', {
        json: { password: `wrong-${i}` },
        headers: { 'x-forwarded-for': xff(clientA, `198.51.100.${i + 1}`) },
      }));
    }
    check('轮换伪造的 XFF 最左段不能绕过限流', rotated.at(-1)?.status === 429, `最后一次 ${rotated.at(-1)?.status}`);

    if (TRUST_HOPS === 0) {
      check(
        '未声明可信代理时所有请求共用一个桶（换 IP 也拦）',
        rotated.every((r, i) => (i < 8 ? r.status === 401 : r.status === 429)),
        rotated.map((r) => r.status).join(','),
      );
      const blocked = await req('POST', '/api/auth/login', {
        json: { password: PASSWORD },
        headers: { 'x-forwarded-for': xff('198.51.100.200') },
      });
      check('未声明可信代理：限流期间正确密码也被拒', blocked.status === 429, `实际 ${blocked.status}`);
    } else {
      // 换一个真实对端地址应重新获得配额（证明是按 IP 分桶，而不是全局锁死）
      const other = await req('POST', '/api/auth/login', {
        json: { password: PASSWORD },
        headers: { 'x-forwarded-for': xff('198.51.100.200') },
      });
      check('可信代理模式下：另一个真实 IP 不受牵连', other.status === 200, `实际 ${other.status}`);
      for (let i = 0; i < 8; i += 1) {
        await req('POST', '/api/auth/login', {
          json: { password: `again-${i}` },
          headers: { 'x-forwarded-for': xff('198.51.100.200') },
        });
      }
      const blockedAgain = await req('POST', '/api/auth/login', {
        json: { password: PASSWORD },
        headers: { 'x-forwarded-for': xff('198.51.100.200') },
      });
      check('同一真实 IP 打满后 429', blockedAgain.status === 429, `实际 ${blockedAgain.status}`);
    }
  }

  section('登出');
  {
    const out = await req('POST', '/api/auth/logout', { cookie });
    check('登出 200', out.status === 200, `实际 ${out.status}`);
    const cleared = (out.headers.getSetCookie?.() ?? []).join(';');
    check('清除 Cookie（Max-Age=0）', /Max-Age=0/i.test(cleared), cleared);
    const after = await req('GET', '/api/projects', { cookie });
    // 无状态令牌的已知边界：登出只清浏览器 Cookie，不吊销已签发的令牌。
    // 需要立即吊销请改密码 / 改 OMNI_SESSION_SECRET（会轮换签名密钥，见 session 轮换测试）。
    check('登出后旧 Cookie 仍可读到过期（无状态令牌边界，已在文档说明）', after.status === 200, `实际 ${after.status}`);
  }

  console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
  if (failures.length > 0) {
    console.log(failures.map((f) => ` - ${f}`).join('\n'));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
