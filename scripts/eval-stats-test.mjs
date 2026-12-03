#!/usr/bin/env node
/**
 * 评测汇总统计口径单元测试（纯函数，无需起服务）
 *
 * 运行：bun scripts/eval-stats-test.mjs
 * （Node 不能直接 import .ts，所以这个脚本用 bun 跑；CI 的 regression job 也用它）
 *
 * 重点覆盖「先按评分筛再统计」这个历史缺陷：只填了耗时/成本、没打分的条目
 * 必须计入平均耗时与总成本，并且各项统计要给出各自的样本数。
 */
import {
  buildEvalCsv,
  csvCell,
  normalizeModelKey,
  sortRowsByRating,
  summarizeEval,
} from '../src/lib/eval-stats.ts';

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
function near(a, b, eps = 1e-9) {
  return typeof a === 'number' && Math.abs(a - b) <= eps;
}

console.log('=== 统计口径：题目给定的三条样例 ===');
{
  const rows = [
    { index: 0, title: 'A', model: 'GPT', modelVersion: '', rating: 5, durationMs: 10_000, costUSD: 0.1 },
    { index: 1, title: 'B', model: 'GPT', modelVersion: '', rating: null, durationMs: 20_000, costUSD: 0.2 },
    { index: 2, title: 'C', model: 'GPT', modelVersion: '', rating: 4, durationMs: null, costUSD: null },
  ];
  const s = summarizeEval(rows);
  const gpt = s.byModel[0];
  check('总内容数 = 3', s.total === 3, String(s.total));
  check('已评分数 = 2', s.rated === 2, String(s.rated));
  check('平均评分 = 4.5（只对已评分求平均）', near(gpt.avgRating, 4.5), String(gpt.avgRating));
  check('平均耗时 = 15s（未评分但填了耗时也计入）', near(gpt.avgDurationMs, 15_000), String(gpt.avgDurationMs));
  check('总成本 = 0.3 USD（未评分但填了成本也计入）', near(gpt.totalCost, 0.3), String(gpt.totalCost));
  check('耗时样本数 = 2', gpt.durationSamples === 2, String(gpt.durationSamples));
  check('成本样本数 = 2', gpt.costSamples === 2, String(gpt.costSamples));
  check('组内内容数 = 3 / 已评 2', gpt.count === 3 && gpt.rated === 2, `${gpt.count}/${gpt.rated}`);
}

console.log('\n=== 只有成本没有评分：不能被丢掉 ===');
{
  const rows = [
    { index: 0, title: 'A', model: 'M', modelVersion: '', rating: null, durationMs: null, costUSD: 0.7 },
    { index: 1, title: 'B', model: 'M', modelVersion: '', rating: null, durationMs: null, costUSD: null },
  ];
  const s = summarizeEval(rows);
  const m = s.byModel[0];
  check('全部未评分时平均分是 null 而不是 0', m.avgRating === null, String(m.avgRating));
  check('总成本仍然统计 = 0.7', near(m.totalCost, 0.7), String(m.totalCost));
  check('成本样本数 = 1', m.costSamples === 1, String(m.costSamples));
  check('耗时无样本时是 null', m.avgDurationMs === null, String(m.avgDurationMs));
  check('没有最佳结果', s.best === null);
}

console.log('\n=== 0 值必须被当作有效数据 ===');
{
  const rows = [
    { index: 0, title: 'A', model: 'M', modelVersion: '', rating: 1, durationMs: 0, costUSD: 0 },
  ];
  const m = summarizeEval(rows).byModel[0];
  check('耗时 0ms 计入样本', m.avgDurationMs === 0 && m.durationSamples === 1, String(m.avgDurationMs));
  check('成本 0 计入样本（总成本 0 而不是 —）', m.totalCost === 0 && m.costSamples === 1, String(m.totalCost));
}

console.log('\n=== 模型名归一化分组 ===');
{
  check('大小写 + 空格 + 连字符归一', normalizeModelKey(' GPT-4O ') === normalizeModelKey('gpt 4o'));
  check('下划线 / 斜杠归一', normalizeModelKey('claude_3/5') === normalizeModelKey('Claude 3 5'));
  check('全角字符经 NFKC 归一', normalizeModelKey('ＧＰＴ－４Ｏ') === normalizeModelKey('gpt-4o'));
  check('不同模型不会被误合并（GPT-4 / GPT-4o）', normalizeModelKey('GPT-4') !== normalizeModelKey('GPT-4o'));

  const rows = [
    { index: 0, title: 'A', model: 'GPT-UI', modelVersion: '2026-05', rating: 5, durationMs: 1000, costUSD: 0.1 },
    { index: 1, title: 'B', model: 'gpt ui', modelVersion: '2026-06', rating: 4, durationMs: 2000, costUSD: 0.2 },
    { index: 2, title: 'C', model: 'GPT-UI', modelVersion: '', rating: null, durationMs: null, costUSD: null },
    { index: 3, title: 'D', model: 'Claude-4', modelVersion: '', rating: 3, durationMs: null, costUSD: null },
    { index: 4, title: 'E', model: '', modelVersion: '', rating: null, durationMs: null, costUSD: null },
  ];
  const s = summarizeEval(rows);
  const gpt = s.byModel.find((m) => m.model === 'GPT-UI');
  check('三种写法合并成一组', !!gpt && gpt.count === 3, JSON.stringify(s.byModel.map((m) => [m.model, m.count])));
  check('展示名取出现次数最多的写法', gpt?.model === 'GPT-UI', gpt?.model);
  check('版本明细保留（2026-05 / 2026-06）', (gpt?.versions.length ?? 0) === 2, JSON.stringify(gpt?.versions));
  check('不同模型各自独立成组（Claude-4 不被并入）', s.byModel.some((m) => m.model === 'Claude-4' && m.count === 1));
  check('未填写模型单独归类', s.byModel.some((m) => m.model === '未填写模型' && m.count === 1));
  check('组顺序按平均分降序', s.byModel[0].model === 'GPT-UI', s.byModel.map((m) => m.model).join(' > '));
}

console.log('\n=== 平均分并列时的处理 ===');
{
  const rows = [
    { index: 2, title: '后', model: 'A', modelVersion: '', rating: 5, durationMs: null, costUSD: null },
    { index: 0, title: '前', model: 'B', modelVersion: '', rating: 5, durationMs: null, costUSD: null },
    { index: 3, title: '多', model: 'B', modelVersion: '', rating: 5, durationMs: null, costUSD: null },
  ];
  const s = summarizeEval(rows);
  check('最佳结果同分取位置靠前者', s.best?.index === 0, String(s.best?.index));
  check('模型组同分时评分样本多的在前', s.byModel[0].model === 'B', s.byModel.map((m) => m.model).join(' > '));
  check('排序数组同分按位置稳定', sortRowsByRating(rows).map((r) => r.index).join(',') === '0,2,3');
}

console.log('\n=== 未评分条目在按评分排序中排在最后 ===');
{
  const rows = [
    { index: 0, title: 'A', model: 'M', modelVersion: '', rating: null, durationMs: 1, costUSD: 1 },
    { index: 1, title: 'B', model: 'M', modelVersion: '', rating: 2, durationMs: null, costUSD: null },
    { index: 2, title: 'C', model: 'M', modelVersion: '', rating: 4, durationMs: null, costUSD: null },
  ];
  check('已评分在前，未评分在后', sortRowsByRating(rows).map((r) => r.index).join(',') === '2,1,0');
}

console.log('\n=== CSV 导出 ===');
{
  const csvRows = [
    {
      index: 0, title: '未评分但有成本', model: 'GPT', modelVersion: 'v1', rating: null,
      durationMs: 12_500, costUSD: 0.25, pros: '', cons: '', notes: '备注', tags: 'a / b',
      prompt: '', generatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      index: 1, title: '=HYPERLINK("http://evil")', model: '+cmd', modelVersion: '@x', rating: 5,
      durationMs: null, costUSD: null, pros: '-danger', cons: '\t=1+1', notes: '含,逗号',
      tags: '', prompt: 'line1\nline2', generatedAt: '',
    },
  ];
  const csv = buildEvalCsv(csvRows);
  const lines = csv.split('\r\n');
  // CSV 与界面一致：按评分从高到低，未评分排最后
  const ratedLine = lines.find((l) => l.startsWith('2,"') || l.includes('HYPERLINK')) ?? '';
  const unratedLine = lines.find((l) => l.includes('未评分但有成本')) ?? '';
  check('表头完整', lines[0] === '位置,标题,模型,版本,评分,生成时间,耗时(秒),成本(USD),优点,缺点,备注,标签,Prompt');
  check('未评分记录不丢（评分列留空，但耗时/成本保留）', unratedLine.startsWith('1,未评分但有成本,GPT,v1,,') && unratedLine.includes(',12.50,0.25,'), unratedLine);
  check('公式注入防护：= 开头', ratedLine.includes(`"'=HYPERLINK(""http://evil"")"`), ratedLine);
  check('公式注入防护：+ / @ / - / Tab 开头', /'\+cmd/.test(ratedLine) && /'@x/.test(ratedLine) && /'-danger/.test(ratedLine) && /"'?\t?=1\+1"/.test(ratedLine), ratedLine);
  check('逗号与换行正确加引号', ratedLine.includes('"含,逗号"') && csv.includes('"line1\nline2"'), ratedLine);
  check('纯数字不受公式防护影响', csvCell(0.25) === '0.25' && csvCell(3) === '3');
  check('双引号翻倍', csvCell('a"b') === '"a""b"');
}

console.log(`\n${failures.length === 0 ? '✅ 全部通过' : '❌ 存在失败'}：${passed} 通过 / ${failures.length} 失败`);
if (failures.length > 0) {
  console.log(failures.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
