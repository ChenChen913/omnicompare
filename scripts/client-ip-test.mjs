#!/usr/bin/env node
/**
 * 登录限流 IP 解析单元测试（纯函数，无需起服务）
 *
 * 运行：bun scripts/client-ip-test.mjs
 * 背景：X-Forwarded-For / X-Real-IP 客户端可伪造。默认（hops=0）必须完全不采信；
 * 声明代理层数后只能取「倒数第 N 段」，最左段永远当作不可信。
 */
import { resolveClientIp, trustedProxyHops, UNTRUSTED_CLIENT_KEY } from '../src/lib/client-ip.ts';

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

const headers = (map) => ({ get: (name) => map[name.toLowerCase()] ?? null });

console.log('=== OMNI_TRUST_PROXY 解析 ===');
check('未设置 → 0（不信任）', trustedProxyHops(undefined) === 0);
check('空串 → 0', trustedProxyHops('') === 0);
check("'0' / 'false' / 'off' → 0", trustedProxyHops('0') === 0 && trustedProxyHops('false') === 0 && trustedProxyHops('off') === 0);
check("'true' → 1 层", trustedProxyHops('true') === 1);
check("'2' → 2 层", trustedProxyHops('2') === 2);
check('负数/非数字 → 0', trustedProxyHops('-1') === 0 && trustedProxyHops('abc') === 0);
check('上限 8 层（防误配）', trustedProxyHops('99') === 8);

console.log('\n=== 默认：不采信任何转发头 ===');
check(
  'hops=0 时伪造 XFF 无效（共用 direct 桶）',
  resolveClientIp(headers({ 'x-forwarded-for': '1.2.3.4' }), 0) === UNTRUSTED_CLIENT_KEY,
);
check(
  'hops=0 时伪造 X-Real-IP 也无效',
  resolveClientIp(headers({ 'x-real-ip': '5.6.7.8' }), 0) === UNTRUSTED_CLIENT_KEY,
);

console.log('\n=== 一层代理（Nginx/Caddy） ===');
check('只有客户端地址 → 取它', resolveClientIp(headers({ 'x-forwarded-for': '203.0.113.7' }), 1) === '203.0.113.7');
check(
  '客户端伪造左段 + 代理追加真实地址 → 取真实地址',
  resolveClientIp(headers({ 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }), 1) === '203.0.113.7',
);
check(
  '伪造多段也只认最后一段',
  resolveClientIp(headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 203.0.113.7' }), 1) === '203.0.113.7',
);
check('XFF 缺失时用 X-Real-IP 兜底', resolveClientIp(headers({ 'x-real-ip': '203.0.113.9' }), 1) === '203.0.113.9');
check('两者都缺失 → unknown', resolveClientIp(headers({}), 1) === 'unknown');

console.log('\n=== 两层代理（Cloudflare → Nginx） ===');
check(
  '两层：取倒数第二段（客户端真实地址）',
  resolveClientIp(headers({ 'x-forwarded-for': '203.0.113.7, 172.64.0.1' }), 2) === '203.0.113.7',
);
check(
  '两层：客户端多塞伪造段也不影响',
  resolveClientIp(headers({ 'x-forwarded-for': '9.9.9.9, 203.0.113.7, 172.64.0.1' }), 2) === '203.0.113.7',
);
check(
  '层数填多了会一路取到最左段（说明必须与真实链路一致）',
  resolveClientIp(headers({ 'x-forwarded-for': '9.9.9.9, 203.0.113.7, 172.64.0.1' }), 3) === '9.9.9.9',
);
check('空段被忽略', resolveClientIp(headers({ 'x-forwarded-for': ' , 203.0.113.7 , ' }), 1) === '203.0.113.7');

console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
if (failures.length > 0) {
  console.log(failures.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
