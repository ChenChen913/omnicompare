#!/usr/bin/env node
/**
 * 生成录制基线测试片（1080p60 / 14s）：
 * - 细网格 + 56px 标题 + 22px 小字 + 运动方块（压缩与边缘细节）
 * - 2s、10s 各一次全屏闪白 + 1kHz 滴声（音画同步测量）
 *
 * 运行：node scripts/recording-bench/make-source.mjs [--force]
 * 字体可用 BENCH_FONT 覆盖（默认 Windows 微软雅黑）。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(DIR, 'source.mp4');
const FONT = process.env.BENCH_FONT ?? 'C:/Windows/Fonts/msyh.ttc';
const force = process.argv.includes('--force');

if (existsSync(OUT) && !force) {
  console.log(`已存在 ${OUT}（--force 可重建）`);
  process.exit(0);
}
if (!existsSync(FONT)) {
  console.error(`找不到字体：${FONT}，请用 BENCH_FONT 指定支持中文的 ttf/ttc`);
  process.exit(1);
}

const filter = readFileSync(path.join(DIR, 'source.filter'), 'utf8')
  // filtergraph 里盘符的冒号必须转义（Windows 字体路径），斜杠统一成正斜杠
  .replaceAll('__FONT__', FONT.replaceAll('\\', '/').replace(/^([A-Za-z]):/, '$1\\:'))
  // ffmpeg 的 filtergraph 不接受跨行；滤镜文件只为人类阅读，传参前压成一行
  .replace(/\s*\r?\n\s*/g, '')
  .trim();
const graphPath = path.join(DIR, 'source.graph.txt');
writeFileSync(graphPath, filter);

const args = [
  '-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=60:d=14',
  '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=14',
  '-f', 'lavfi', '-i', 'sine=f=1000:r=48000:d=0.18',
  '-filter_complex', filter,
  '-map', '[v]', '-map', '[a]',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k',
  '-shortest', '-movflags', '+faststart',
  OUT,
];
const r = spawnSync('ffmpeg', args, { stdio: 'inherit', timeout: 300_000 });
if (r.status !== 0) process.exit(r.status ?? 1);

const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,r_frame_rate,bit_rate', '-show_entries', 'format=duration,size,bit_rate', '-of', 'json', OUT], { encoding: 'utf8' });
console.log(probe.stdout);
