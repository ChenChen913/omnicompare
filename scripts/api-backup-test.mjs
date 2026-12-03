#!/usr/bin/env node
/**
 * 备份 / 恢复 / 数据可靠性集成测试
 *
 * 覆盖：
 * - 单项目导出 ZIP 的结构（backup.json + 清单 + 文件）
 * - 导入预览（dryRun）不落盘
 * - 导入后项目 id / 文件名全部重生成，标题 / 布局 / 评测信息 / 文件内容完整还原
 * - 非法 ZIP、路径穿越条目被拒绝，且不会在数据目录外留下文件
 * - 清单损坏时：列表标记 broken、详情返回 MANIFEST_CORRUPT、原文件不被覆盖
 * - 整实例备份与「新增式」恢复
 *
 * 用法（务必指向测试实例，不要对生产数据目录跑）：
 *   OMNI_DATA_DIR=/tmp/omni-test node scripts/api-backup-test.mjs http://localhost:3100
 *   # DATA_DIR 用于「清单损坏」用例直接写坏文件；不传则跳过该项
 */
import { promises as fsp } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { unzipSync, zipSync } from 'fflate';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const DATA_DIR = process.env.OMNI_DATA_DIR || '';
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

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);

async function req(method, p, { json, form, body, headers } = {}) {
  const init = { method, redirect: 'manual', headers: { ...headers } };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (form) {
    init.body = form;
  } else if (body) {
    init.body = body;
  }
  const res = await fetch(`${BASE}${p}`, init);
  const buf = Buffer.from(await res.arrayBuffer());
  let parsed = null;
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('json')) {
    try {
      parsed = JSON.parse(buf.toString('utf8'));
    } catch {
      parsed = null;
    }
  }
  return { status: res.status, body: parsed, buf, headers: res.headers };
}

async function createProject(name) {
  const r = await req('POST', '/api/projects', { json: { name } });
  if (r.status !== 201 || !r.body?.id) throw new Error(`创建项目失败：${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

async function uploadPng(projectId, slot = 0) {
  const fd = new FormData();
  fd.append('file', new Blob([PNG], { type: 'image/png' }), 'pixel.png');
  fd.append('slot', String(slot));
  const r = await req('POST', `/api/videos/upload?project=${encodeURIComponent(projectId)}`, { form: fd });
  if (r.status !== 200 || !r.body?.slots) throw new Error(`上传失败：${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

async function main() {
  console.log(`OmniCompare 备份/恢复测试 → ${BASE}\n`);
  const health = await req('GET', '/api');
  if (health.status !== 200) {
    console.error(`服务不可达（GET /api → ${health.status}）`);
    process.exit(2);
  }

  const stamp = Date.now().toString(36);
  const project = await createProject(`备份测试-${stamp}`);
  const p1 = project.id;

  section('准备：上传内容 + 写入评测信息');
  let originalFilename = '';
  {
    const m = await uploadPng(p1, 0);
    const file = m.slots[0].image;
    originalFilename = file?.filename ?? '';
    check('图片已落入位置 0', !!file?.filename, JSON.stringify(m.slots[0]));
    const patch = await req('PATCH', `/api/videos?project=${encodeURIComponent(p1)}`, {
      json: {
        slot: 0,
        title: '模型 A 的结果',
        eval: {
          model: 'GPT-Test',
          modelVersion: 'v1',
          rating: 5,
          prompt: '画一个像素',
          tags: ['基准', '图片'],
          durationMs: 1234,
          costUSD: 0.02,
          pros: '清晰',
          cons: '太简单',
          notes: '人工复核',
        },
      },
    });
    check('评测信息写入成功', patch.status === 200 && patch.body?.slots?.[0]?.eval?.rating === 5);
    check('评测字段完整', patch.body?.slots?.[0]?.eval?.model === 'GPT-Test' && patch.body?.slots?.[0]?.eval?.tags?.length === 2);
    check('标题同时保存', patch.body?.slots?.[0]?.title === '模型 A 的结果');
    const edit = await req('PATCH', `/api/projects/${encodeURIComponent(p1)}/edit`, {
      json: {
        config: {
          intro: { enabled: true, duration: 3, topic: '备份里的剪辑配置' },
          textStyle: { fontSize: 44, color: '#abcdef' },
        },
      },
    });
    check('项目剪辑配置写入成功', edit.status === 200 && edit.body?.config?.intro?.duration === 3, `${edit.status} ${JSON.stringify(edit.body)}`);
  }

  section('单项目导出 ZIP');
  let exported;
  {
    const r = await req('GET', `/api/projects/${encodeURIComponent(p1)}/export`);
    check('导出返回 200', r.status === 200, `实际 ${r.status}`);
    check('Content-Type 为 zip', /application\/zip/.test(r.headers.get('content-type') ?? ''));
    check('附件文件名以 .zip 结尾', /attachment;[\s\S]*\.zip/.test(r.headers.get('content-disposition') ?? ''));
    exported = r.buf;
    let entries = {};
    try {
      entries = unzipSync(new Uint8Array(exported));
    } catch {
      /* 下面统一断言 */
    }
    const keys = Object.keys(entries);
    check('包内含 backup.json', keys.includes('backup.json'), keys.slice(0, 5).join(', '));
    check('包内含项目清单', keys.includes(`projects/${p1}/manifest.json`));
    check('包内含内容文件', keys.some((k) => k.startsWith(`projects/${p1}/files/`)), keys.join(', '));
    const meta = JSON.parse(Buffer.from(entries['backup.json'] ?? []).toString('utf8'));
    check('backup.json 元数据正确', meta.format === 'omnicompare-backup' && meta.kind === 'project' && meta.projects?.[0]?.id === p1);
    const manifest = JSON.parse(Buffer.from(entries[`projects/${p1}/manifest.json`] ?? []).toString('utf8'));
    check('清单保留评测信息', manifest.items?.[0]?.eval?.rating === 5);
    check('清单保留剪辑配置', manifest.edit?.intro?.topic === '备份里的剪辑配置', JSON.stringify(manifest.edit));
  }

  section('导入预览（dryRun 不落盘）');
  {
    const before = await req('GET', '/api/projects');
    const r = await req('POST', '/api/projects/import?dryRun=1', {
      body: exported,
      headers: { 'Content-Type': 'application/zip' },
    });
    check('预览返回 200', r.status === 200, `${r.status} ${JSON.stringify(r.body)}`);
    check('预览识别 1 个项目', r.body?.projects?.length === 1 && r.body.projects[0].itemCount === 1);
    check('预览不生成 newId', !r.body?.projects?.[0]?.newId);
    const after = await req('GET', '/api/projects');
    check('预览不新增项目', after.body?.length === before.body?.length);
  }

  section('导入恢复');
  let importedId = null;
  {
    const r = await req('POST', '/api/projects/import', {
      body: exported,
      headers: { 'Content-Type': 'application/zip' },
    });
    check('导入返回 201', r.status === 201, `${r.status} ${JSON.stringify(r.body)}`);
    importedId = r.body?.projects?.[0]?.newId ?? null;
    check('导入返回新项目 id', typeof importedId === 'string' && importedId !== p1);

    const detail = await req('GET', `/api/projects/${encodeURIComponent(importedId)}`);
    check('新项目可读取', detail.status === 200);
    const item = detail.body?.items?.[0];
    check('条目数量还原', detail.body?.items?.length === 1);
    check('标题还原', item?.title === '模型 A 的结果');
    check('评测信息还原', item?.eval?.model === 'GPT-Test' && item?.eval?.rating === 5 && item?.eval?.costUSD === 0.02);
    const editDetail = await req('GET', `/api/projects/${encodeURIComponent(importedId)}/edit`);
    check('剪辑配置随项目还原', editDetail.body?.config?.intro?.topic === '备份里的剪辑配置' && editDetail.body?.config?.intro?.duration === 3, JSON.stringify(editDetail.body?.config?.intro));
    check('文件名已重生成', !!item?.file?.filename && item.file.filename !== originalFilename, `${originalFilename} → ${item?.file?.filename}`);
    const f = await req('GET', `/api/files/${encodeURIComponent(item?.file?.filename ?? '')}`);
    check('内容文件可访问', f.status === 200 && f.buf.length === PNG.length);
  }

  section('恶意 / 损坏备份包');
  {
    const before = await req('GET', '/api/projects');
    const evil = zipSync({
      'backup.json': new TextEncoder().encode(
        JSON.stringify({ format: 'omnicompare-backup', version: 1, kind: 'project', exportedAt: '', projects: [], missing: [] }),
      ),
      '../escape.txt': new TextEncoder().encode('pwned'),
    });
    const r = await req('POST', '/api/projects/import', {
      body: Buffer.from(evil),
      headers: { 'Content-Type': 'application/zip' },
    });
    check('路径穿越条目被拒绝', r.status === 400, `${r.status} ${JSON.stringify(r.body)}`);
    const after = await req('GET', '/api/projects');
    check('恶意包未新增项目', after.body?.length === before.body?.length);
    if (DATA_DIR) {
      const escaped = await fsp
        .access(path.join(DATA_DIR, 'escape.txt'))
        .then(() => true)
        .catch(() => false);
      check('数据目录内没有逃逸文件', !escaped);
    }

    const junk = await req('POST', '/api/projects/import', {
      body: Buffer.from('not a zip at all'),
      headers: { 'Content-Type': 'application/zip' },
    });
    check('非 ZIP 内容返回 400', junk.status === 400, `实际 ${junk.status}`);
  }

  section('整实例备份与新增式恢复');
  {
    const r = await req('GET', '/api/backup');
    check('实例备份返回 200', r.status === 200, `实际 ${r.status}`);
    let keys = [];
    try {
      keys = Object.keys(unzipSync(new Uint8Array(r.buf)));
    } catch {
      keys = [];
    }
    check('实例备份包含当前测试项目', keys.includes(`projects/${p1}/manifest.json`), keys.slice(0, 4).join(', '));
    check('实例备份 kind=instance', JSON.parse(Buffer.from(unzipSync(new Uint8Array(r.buf))['backup.json'] ?? []).toString('utf8')).kind === 'instance');
    const countBefore = (await req('GET', '/api/projects')).body?.length ?? 0;
    const restore = await req('POST', '/api/backup/restore', {
      body: r.buf,
      headers: { 'Content-Type': 'application/zip' },
    });
    check('恢复成功', restore.status === 201, `${restore.status} ${JSON.stringify(restore.body)}`);
    const countAfter = (await req('GET', '/api/projects')).body?.length ?? 0;
    check('恢复为新增（不覆盖）', countAfter > countBefore, `${countBefore} → ${countAfter}`);
  }

  section('清单损坏：显式报错而不是静默清空');
  if (!DATA_DIR) {
    console.log('  ⏭  未设置 OMNI_DATA_DIR，跳过（该用例需要直接写坏文件）');
  } else {
    const broken = await createProject(`损坏测试-${stamp}`);
    const manifestPath = path.join(DATA_DIR, 'projects', broken.id, 'manifest.json');
    await fsp.writeFile(manifestPath, '{ this is not json', 'utf8');
    const detail = await req('GET', `/api/projects/${encodeURIComponent(broken.id)}`);
    check('详情返回 500', detail.status === 500, `实际 ${detail.status}`);
    check('返回 MANIFEST_CORRUPT 码', detail.body?.code === 'MANIFEST_CORRUPT', JSON.stringify(detail.body));
    const list = await req('GET', '/api/projects');
    const brokenSummary = (list.body ?? []).find((p) => p.id === broken.id);
    check('列表把损坏项目标记为 broken', brokenSummary?.broken === true);
    const stillBad = await fsp.readFile(manifestPath, 'utf8');
    check('损坏文件未被覆盖', stillBad.includes('not json'));
    const del = await req('DELETE', `/api/projects/${encodeURIComponent(broken.id)}`);
    check('损坏项目仍可删除', del.status === 200);

    // 崩溃现场：writeProject 已 mkdir 但尚未 rename，目录里没有 manifest.json。
    // 这种目录不能被当成「空项目」出现在列表里，否则会变幽灵项目。
    const ghostId = randomUUID();
    const ghostDir = path.join(DATA_DIR, 'projects', ghostId);
    await fsp.mkdir(path.join(ghostDir, 'files'), { recursive: true });
    const listWithGhost = await req('GET', '/api/projects');
    check('无清单的空目录不进入项目列表', !(listWithGhost.body ?? []).some((p) => p.id === ghostId));
    await fsp.rm(ghostDir, { recursive: true, force: true });
  }

  section('清理');
  {
    if (importedId) {
      const del = await req('DELETE', `/api/projects/${encodeURIComponent(importedId)}`);
      check('导入的项目可正常删除', del.status === 200);
    }
    const del = await req('DELETE', `/api/projects/${encodeURIComponent(p1)}`);
    check('测试项目已清理', del.status === 200);
    // 恢复出来的副本也删掉（按名称查找，避免误删其他项目）
    const list = await req('GET', '/api/projects');
    for (const p of list.body ?? []) {
      if (p.name === `备份测试-${stamp}`) {
        await req('DELETE', `/api/projects/${encodeURIComponent(p.id)}`);
      }
    }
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
