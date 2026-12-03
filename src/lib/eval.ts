/**
 * 人工评测信息（schema v2 可扩展字段，全部可选）
 *
 * 设计原则：不进必填、不建独立表、不引入评分服务。一个条目只有在用户真正
 * 填过评测后才带 `eval` 对象；旧清单没有该字段 = 未评测，渲染与写路径零影响。
 *
 * 字段边界（写入 API 与磁盘归一化共用同一份判据）：
 * - prompt / pros / cons / notes：≤2000 字，空串视为清除
 * - model / modelVersion：≤100 字，空串视为清除
 * - rating：1-5 整数；null 清除
 * - tags：≤8 个、每个 ≤24 字、去重；空数组清除
 * - generatedAt：可被 Date.parse 的 ISO 字符串；null 清除
 * - durationMs：0 - 24h 整数
 * - costUSD：0 - 1,000,000 的有限数（保留 6 位小数）
 */
import { ItemEval } from './types';

export const EVAL_TEXT_MAX = 2000;
export const EVAL_MODEL_MAX = 100;
export const EVAL_TAGS_MAX = 8;
export const EVAL_TAG_MAX = 24;
export const EVAL_DURATION_MAX = 24 * 60 * 60 * 1000;
export const EVAL_COST_MAX = 1_000_000;

const TEXT_KEYS = ['prompt', 'pros', 'cons', 'notes'] as const;
const MODEL_KEYS = ['model', 'modelVersion'] as const;

function cleanString(v: unknown, max: number): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (!s) return null;
  return s.slice(0, max);
}

/**
 * 宽容归一化（读盘）：非法字段直接丢弃，绝不因为一条脏数据让整个项目读不出来。
 */
export function normalizeEval(raw: unknown): ItemEval | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: ItemEval = {};

  for (const key of TEXT_KEYS) {
    const v = cleanString(r[key], EVAL_TEXT_MAX);
    if (typeof v === 'string') out[key] = v;
  }
  for (const key of MODEL_KEYS) {
    const v = cleanString(r[key], EVAL_MODEL_MAX);
    if (typeof v === 'string') out[key] = v;
  }

  const rating = Number(r.rating);
  if (Number.isInteger(rating) && rating >= 1 && rating <= 5) out.rating = rating;

  const duration = Number(r.durationMs);
  if (Number.isFinite(duration) && duration >= 0 && duration <= EVAL_DURATION_MAX) {
    out.durationMs = Math.round(duration);
  }

  const cost = Number(r.costUSD);
  if (Number.isFinite(cost) && cost >= 0 && cost <= EVAL_COST_MAX) {
    out.costUSD = Math.round(cost * 1e6) / 1e6;
  }

  if (typeof r.generatedAt === 'string' && !Number.isNaN(Date.parse(r.generatedAt))) {
    out.generatedAt = new Date(r.generatedAt).toISOString();
  }

  if (Array.isArray(r.tags)) {
    const tags = [
      ...new Set(
        r.tags
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.trim().slice(0, EVAL_TAG_MAX))
          .filter(Boolean),
      ),
    ].slice(0, EVAL_TAGS_MAX);
    if (tags.length > 0) out.tags = tags;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export type EvalPatch = Partial<Record<keyof ItemEval, unknown>>;

/**
 * 严格校验（写接口）：返回「已校验的补丁」或错误消息。
 * null 表示显式清除该字段（与缺省「不修改」区分）。
 */
export function parseEvalPatch(raw: unknown): { patch: EvalPatch } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: '评测信息需为对象' };
  }
  const r = raw as Record<string, unknown>;
  const patch: EvalPatch = {};

  for (const key of TEXT_KEYS) {
    if (r[key] === undefined) continue;
    if (r[key] !== null && typeof r[key] !== 'string') return { error: `${key} 需为字符串` };
    const v = cleanString(r[key], EVAL_TEXT_MAX);
    patch[key] = v;
  }
  for (const key of MODEL_KEYS) {
    if (r[key] === undefined) continue;
    if (r[key] !== null && typeof r[key] !== 'string') return { error: `${key} 需为字符串` };
    const v = cleanString(r[key], EVAL_MODEL_MAX);
    patch[key] = v;
  }

  if (r.rating !== undefined) {
    if (r.rating === null) patch.rating = null;
    else if (typeof r.rating === 'number' && Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5) {
      patch.rating = r.rating;
    } else return { error: '评分需为 1-5 的整数，或 null 清除' };
  }

  if (r.durationMs !== undefined) {
    if (r.durationMs === null) patch.durationMs = null;
    else if (
      typeof r.durationMs === 'number' &&
      Number.isFinite(r.durationMs) &&
      r.durationMs >= 0 &&
      r.durationMs <= EVAL_DURATION_MAX
    ) {
      patch.durationMs = Math.round(r.durationMs);
    } else return { error: '生成耗时需为 0-24h 的毫秒数' };
  }

  if (r.costUSD !== undefined) {
    if (r.costUSD === null) patch.costUSD = null;
    else if (
      typeof r.costUSD === 'number' &&
      Number.isFinite(r.costUSD) &&
      r.costUSD >= 0 &&
      r.costUSD <= EVAL_COST_MAX
    ) {
      patch.costUSD = Math.round(r.costUSD * 1e6) / 1e6;
    } else return { error: '成本需为 0-1000000 的数字' };
  }

  if (r.generatedAt !== undefined) {
    if (r.generatedAt === null) patch.generatedAt = null;
    else if (typeof r.generatedAt === 'string' && !Number.isNaN(Date.parse(r.generatedAt))) {
      patch.generatedAt = new Date(r.generatedAt).toISOString();
    } else return { error: '生成时间需为合法的日期时间' };
  }

  if (r.tags !== undefined) {
    if (r.tags === null) patch.tags = null;
    else if (!Array.isArray(r.tags) || r.tags.some((t) => typeof t !== 'string')) {
      return { error: '标签需为字符串数组' };
    } else {
      const tags = [...new Set((r.tags as string[]).map((t) => t.trim().slice(0, EVAL_TAG_MAX)).filter(Boolean))];
      if (tags.length > EVAL_TAGS_MAX) return { error: `标签最多 ${EVAL_TAGS_MAX} 个` };
      patch.tags = tags.length > 0 ? tags : null;
    }
  }

  if (Object.keys(patch).length === 0) return { error: '没有可更新的评测字段' };
  return { patch };
}

/** 把已校验补丁合并进现有评测信息（null = 删除该键；合并后为空则整体清除） */
export function mergeEval(current: ItemEval | undefined, patch: EvalPatch): ItemEval | undefined {
  const next: Record<string, unknown> = { ...(current ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return normalizeEval(next);
}

/** 展示用：把毫秒格式化为「3.2s / 1m 05s」 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return `${m}m ${String(s).padStart(2, '0')}s`;
}
