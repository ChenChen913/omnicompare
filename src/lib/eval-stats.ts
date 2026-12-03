/**
 * 评测汇总的统计口径（纯函数，UI 与测试共用）
 *
 * 关键规则（四项统计各自独立取样，互不牵连）：
 * - 总内容数：清单里有内容的条目（未评测也算）
 * - 已评分数：rating 为 1-5 的条目
 * - 平均评分：只对已评分条目求平均
 * - 平均耗时：只对填写了 durationMs 的条目求平均（**不要求已评分**）
 * - 总成本：只对填写了 costUSD 的条目求和（**不要求已评分**）
 * 历史缺陷：先筛「已评分」再算耗时/成本，导致「只填了成本或耗时、没打分」的条目
 * 被整条丢弃（总分、平均耗时都偏小）。现在按字段独立取样，并给出样本数。
 *
 * 模型归组：按「大小写、空白、连字符、下划线、斜杠」归一后的键分组合并，
 * 展示名取该组出现次数最多的原始写法（同票取最早出现的），不做任何模型库映射。
 * 不同版本（modelVersion）并入同一模型组，版本明细在组内单独列出。
 */

export interface EvalStatRow {
  /** 内容位序号（0 起），用于「同分取位置靠前」的稳定排序 */
  index: number;
  title: string;
  model: string;
  modelVersion: string;
  /** null = 未评分 */
  rating: number | null;
  /** null = 未填写 */
  durationMs: number | null;
  /** null = 未填写 */
  costUSD: number | null;
}

export interface ModelStat {
  /** 归一化后的分组键（空串 = 未填写模型） */
  key: string;
  /** 展示名 */
  model: string;
  /** 该组内容数 */
  count: number;
  /** 该组已评分数 */
  rated: number;
  /** 平均评分；无评分样本时为 null */
  avgRating: number | null;
  /** 平均耗时（毫秒）；无耗时样本时为 null */
  avgDurationMs: number | null;
  /** 耗时样本数 */
  durationSamples: number;
  /** 总成本（USD）；无成本样本时为 null */
  totalCost: number | null;
  /** 成本样本数 */
  costSamples: number;
  /** 版本明细（按出现次数降序，同票按首次出现顺序） */
  versions: { version: string; count: number }[];
}

export interface EvalSummary {
  /** 总内容数 */
  total: number;
  /** 已评分数 */
  rated: number;
  /** 耗时样本数（全局） */
  durationSamples: number;
  /** 成本样本数（全局） */
  costSamples: number;
  /** 按平均分降序（无评分组排最后） */
  byModel: ModelStat[];
  /** 评分最高的一条；同分取位置靠前。没有评分时为 null */
  best: EvalStatRow | null;
}

export const NO_MODEL_LABEL = '未填写模型';

/** 模型名归一化：只做可解释的字符级处理，不引入模型库 */
export function normalizeModelKey(model: string): string {
  return model
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_·/]+/g, '');
}

function bumpCount(map: Map<string, number>, value: string): void {
  map.set(value, (map.get(value) ?? 0) + 1);
}

/** 出现次数最多的写法；同票取首次出现（Map 保持插入顺序） */
function pickDisplayName(counts: Map<string, number>): string {
  let best = '';
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

export function summarizeEval(rows: EvalStatRow[]): EvalSummary {
  interface Bucket {
    key: string;
    display: Map<string, number>;
    versions: Map<string, number>;
    count: number;
    rated: number;
    ratingSum: number;
    durationSum: number;
    durationSamples: number;
    costSum: number;
    costSamples: number;
  }

  const buckets = new Map<string, Bucket>();
  let rated = 0;
  let durationSamples = 0;
  let costSamples = 0;
  let best: EvalStatRow | null = null;

  for (const row of rows) {
    const rating = typeof row.rating === 'number' && row.rating >= 1 && row.rating <= 5 ? row.rating : null;
    const duration =
      typeof row.durationMs === 'number' && Number.isFinite(row.durationMs) && row.durationMs >= 0
        ? row.durationMs
        : null;
    const cost =
      typeof row.costUSD === 'number' && Number.isFinite(row.costUSD) && row.costUSD >= 0 ? row.costUSD : null;

    const key = normalizeModelKey(row.model ?? '');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        display: new Map(),
        versions: new Map(),
        count: 0,
        rated: 0,
        ratingSum: 0,
        durationSum: 0,
        durationSamples: 0,
        costSum: 0,
        costSamples: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    bumpCount(bucket.display, (row.model ?? '').trim() || NO_MODEL_LABEL);
    const version = (row.modelVersion ?? '').trim();
    if (version) bumpCount(bucket.versions, version);

    if (rating !== null) {
      bucket.rated += 1;
      bucket.ratingSum += rating;
      rated += 1;
      if (!best || rating > (best.rating ?? 0) || (rating === best.rating && row.index < best.index)) {
        best = row;
      }
    }
    if (duration !== null) {
      bucket.durationSum += duration;
      bucket.durationSamples += 1;
      durationSamples += 1;
    }
    if (cost !== null) {
      bucket.costSum += cost;
      bucket.costSamples += 1;
      costSamples += 1;
    }
  }

  const byModel: ModelStat[] = [...buckets.values()].map((b) => {
    const versions = [...b.versions.entries()]
      .sort((a, b2) => b2[1] - a[1])
      .map(([version, count]) => ({ version, count }));
    return {
      key: b.key,
      model: pickDisplayName(b.display),
      count: b.count,
      rated: b.rated,
      avgRating: b.rated > 0 ? b.ratingSum / b.rated : null,
      avgDurationMs: b.durationSamples > 0 ? b.durationSum / b.durationSamples : null,
      durationSamples: b.durationSamples,
      totalCost: b.costSamples > 0 ? b.costSum : null,
      costSamples: b.costSamples,
      versions,
    };
  });

  byModel.sort(
    (a, b) =>
      (b.avgRating ?? -1) - (a.avgRating ?? -1) ||
      b.rated - a.rated ||
      b.count - a.count ||
      a.model.localeCompare(b.model, 'zh-Hans-CN'),
  );

  return { total: rows.length, rated, durationSamples, costSamples, byModel, best };
}

/** 按评分从高到低排（未评分排最后，同分按位置）；用于表格、CSV 与「按评分排序」 */
export function sortRowsByRating<T extends { rating: number | null; index: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.index - b.index);
}

/* ============================== CSV 导出 ============================== */

/**
 * CSV 单元格转义：
 * - 双引号翻倍；含逗号/引号/换行时整体加引号
 * - 文本以公式字符开头（= + - @ Tab CR LF）时前置单引号，防 Excel 公式注入
 */
export function csvCell(v: string | number | null): string {
  let s = v === null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r\n]/.test(s)) s = `'${s}`;
  return /[",\n\r\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface EvalCsvRow extends EvalStatRow {
  generatedAt: string;
  pros: string;
  cons: string;
  notes: string;
  tags: string;
  prompt: string;
}

export const EVAL_CSV_HEADER = [
  '位置', '标题', '模型', '版本', '评分', '生成时间', '耗时(秒)', '成本(USD)',
  '优点', '缺点', '备注', '标签', 'Prompt',
] as const;

/** 生成 CSV 文本（不含 BOM；调用方写入时自行加 BOM 让 Excel 正确识别 UTF-8） */
export function buildEvalCsv(rows: EvalCsvRow[]): string {
  const lines = [EVAL_CSV_HEADER.join(',')];
  for (const r of sortRowsByRating(rows)) {
    lines.push(
      [
        r.index + 1,
        r.title,
        r.model,
        r.modelVersion,
        r.rating ?? '',
        r.generatedAt,
        r.durationMs !== null ? (r.durationMs / 1000).toFixed(2) : '',
        r.costUSD !== null ? r.costUSD : '',
        r.pros,
        r.cons,
        r.notes,
        r.tags,
        r.prompt,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
