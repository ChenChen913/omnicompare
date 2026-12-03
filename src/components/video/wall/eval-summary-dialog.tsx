'use client';

/**
 * 项目评测汇总：按模型统计平均分 / 耗时 / 成本，列出排序后的结果，导出 CSV。
 *
 * 刻意保持轻量：只读当前清单，不新增后端统计接口，不做图表。
 * 统计口径全部交给 `@/lib/eval-stats` 的纯函数（另有单元测试覆盖）：
 * 平均分只取已评分，平均耗时与总成本按字段独立取样，未评分但填了成本/耗时的条目不会被丢。
 * 「按评分排序」复用现有 reorder API（按 id 锚点重排，不重建条目）。
 */
import { useMemo } from 'react';
import { ArrowDownWideNarrow, Download, Star, Trophy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { Slot } from '@/lib/types';
import { formatDuration } from '@/lib/eval';
import {
  buildEvalCsv,
  summarizeEval,
  sortRowsByRating,
  type EvalCsvRow,
} from '@/lib/eval-stats';

function toRows(slots: Slot[]): EvalCsvRow[] {
  return slots
    .filter((s) => !!(s.video || s.html || s.image))
    .map((s) => ({
      index: s.index,
      title: s.title.trim() || `位置 ${s.index + 1}`,
      model: s.eval?.model ?? '',
      modelVersion: s.eval?.modelVersion ?? '',
      rating: s.eval?.rating ?? null,
      durationMs: s.eval?.durationMs ?? null,
      costUSD: s.eval?.costUSD ?? null,
      notes: s.eval?.notes ?? '',
      pros: s.eval?.pros ?? '',
      cons: s.eval?.cons ?? '',
      tags: (s.eval?.tags ?? []).join(' / '),
      prompt: s.eval?.prompt ?? '',
      generatedAt: s.eval?.generatedAt ?? '',
    }));
}

/** 统计值 + 样本数：无样本时只显示占位符 */
function Stat({ value, samples }: { value: string | null; samples: number }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-baseline justify-end gap-1">
      <span>{value}</span>
      <span className="text-[10px] text-muted-foreground/70">n={samples}</span>
    </span>
  );
}

export function EvalSummaryDialog({
  open,
  slots,
  onClose,
  onSortByRating,
  sorting,
}: {
  open: boolean;
  slots: Slot[];
  onClose: () => void;
  onSortByRating: (order: number[]) => void;
  sorting: boolean;
}) {
  const rows = useMemo(() => toRows(slots), [slots]);
  const summary = useMemo(() => summarizeEval(rows), [rows]);
  const sortedRows = useMemo(() => sortRowsByRating(rows), [rows]);
  // 排序接口要求「0..n-1 的完整排列」，不能只提交已评分项：
  // 未评分项按原顺序排在已评分项之后，否则任何「部分评分」的项目都会 400。
  const sortOrder = useMemo(() => sortedRows.map((r) => r.index), [sortedRows]);
  const best = summary.best;

  function exportCsv() {
    // 带 BOM，Excel 打开中文不乱码；转义与公式注入防护见 lib/eval-stats.ts
    const blob = new Blob([`\ufeff${buildEvalCsv(rows)}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omnicompare-eval-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[86vh] overflow-y-auto border-border bg-card text-card-foreground sm:max-w-[42rem]">
        <DialogHeader>
          <DialogTitle>评测汇总</DialogTitle>
          <DialogDescription>
            内容 {summary.total} 条 · 已评分 {summary.rated} 条 · 有效耗时 {summary.durationSamples} 条 · 有效成本{' '}
            {summary.costSamples} 条。平均分只统计已评分；平均耗时与总成本按字段独立统计，未评分的条目也计入。
          </DialogDescription>
        </DialogHeader>

        {rows.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">当前项目还没有内容。</p>
        ) : (
          <div className="grid gap-4">
            {best && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2.5">
                <Trophy className="h-4 w-4 shrink-0 text-amber-500" aria-hidden />
                <p className="min-w-0 flex-1 truncate text-[13px]">
                  最佳结果：<span className="font-semibold">{best.title}</span>
                  {best.model && <span className="text-muted-foreground"> · {best.model}</span>}
                </p>
                <span className="shrink-0 text-[12px] font-semibold tabular-nums text-amber-500">{best.rating}/5</span>
              </div>
            )}

            {summary.byModel.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[34rem] text-[12px]">
                  <thead className="bg-muted/50 text-left text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">模型</th>
                      <th className="px-2 py-2 text-right font-medium">内容</th>
                      <th className="px-2 py-2 text-right font-medium">已评</th>
                      <th className="px-2 py-2 text-right font-medium">平均分</th>
                      <th className="px-2 py-2 text-right font-medium">平均耗时</th>
                      <th className="px-3 py-2 text-right font-medium">总成本</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byModel.map((m) => (
                      <tr key={m.key || '__none__'} className="border-t border-border/70 align-top">
                        <td className="max-w-[13rem] px-3 py-2">
                          <span className="block truncate">{m.model}</span>
                          {m.versions.length > 0 && (
                            <span className="mt-0.5 block truncate text-[10px] text-muted-foreground/80" title={
                              m.versions.map((v) => `${v.version} ×${v.count}`).join(' · ')
                            }>
                              {m.versions.slice(0, 2).map((v) => `${v.version} ×${v.count}`).join(' · ')}
                              {m.versions.length > 2 ? ` +${m.versions.length - 2}` : ''}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{m.count}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{m.rated}</td>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums">
                          {m.avgRating !== null ? m.avgRating.toFixed(1) : <span className="text-muted-foreground">—</span>}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                          <Stat value={m.avgDurationMs !== null ? formatDuration(m.avgDurationMs) : null} samples={m.durationSamples} />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          <Stat value={m.totalCost !== null ? `$${m.totalCost.toFixed(4)}` : null} samples={m.costSamples} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid gap-1.5">
              <p className="text-[12px] font-medium text-muted-foreground">按评分排列（未评分排在最后）</p>
              <ul className="grid gap-1">
                {sortedRows.map((r) => (
                  <li
                    key={r.index}
                    className="flex items-center gap-2 rounded-md border border-border/60 px-2.5 py-1.5 text-[12px]"
                  >
                    <span className="w-6 shrink-0 tabular-nums text-muted-foreground">{r.index + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{r.title}</span>
                    {r.model && <span className="hidden max-w-[7rem] shrink-0 truncate text-muted-foreground sm:inline">{r.model}</span>}
                    <span className={cn('inline-flex shrink-0 items-center gap-0.5 tabular-nums', r.rating ? 'text-amber-500' : 'text-muted-foreground/50')}>
                      <Star className={cn('h-3 w-3', r.rating && 'fill-amber-400 text-amber-400')} aria-hidden />
                      {r.rating ?? '—'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <button
            type="button"
            onClick={exportCsv}
            disabled={rows.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[12px] font-medium transition-colors hover:bg-accent disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            导出 CSV
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSortByRating(sortOrder)}
              disabled={sorting || sortOrder.length < 2}
              title={sortOrder.length < 2 ? '至少需要两个内容条目' : '按评分从高到低重排内容位置（未评分排最后）'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[12px] font-medium transition-colors hover:bg-accent disabled:opacity-40"
            >
              <ArrowDownWideNarrow className="h-3.5 w-3.5" aria-hidden />
              {sorting ? '排序中…' : '按评分排序'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              关闭
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
