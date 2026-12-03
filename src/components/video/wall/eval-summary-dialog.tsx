'use client';

/**
 * 项目评测汇总：按模型统计平均分/耗时/成本，列出排序后的结果，导出 CSV。
 *
 * 刻意保持轻量：只读当前清单，不新增后端统计接口，不做图表。
 * 「按评分排序」复用现有 reorder API（按 id 锚点重排，不重建条目）。
 */
import { useMemo } from 'react';
import { ArrowDownWideNarrow, Download, Star, Trophy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { Slot } from '@/lib/types';
import { formatDuration } from '@/lib/eval';

interface Row {
  index: number;
  title: string;
  model: string;
  version: string;
  rating: number;
  durationMs: number | null;
  costUSD: number | null;
  notes: string;
  pros: string;
  cons: string;
  tags: string;
  prompt: string;
  generatedAt: string;
}

function toRows(slots: Slot[]): Row[] {
  return slots
    .filter((s) => !!(s.video || s.html || s.image))
    .map((s) => ({
      index: s.index,
      title: s.title.trim() || `位置 ${s.index + 1}`,
      model: s.eval?.model ?? '',
      version: s.eval?.modelVersion ?? '',
      rating: s.eval?.rating ?? 0,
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

/** CSV 单元格转义：双引号翻倍，含分隔符/换行时整体加引号；文本以公式字符开头时加前缀防 Excel 公式注入 */
function csvCell(v: string | number): string {
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
  const rated = rows.filter((r) => r.rating > 0);
  const byModel = useMemo(() => {
    const map = new Map<string, { count: number; rated: number; sum: number; durations: number[]; cost: number }>();
    for (const r of rated) {
      const key = r.model.trim() || '未填写模型';
      const cur = map.get(key) ?? { count: 0, rated: 0, sum: 0, durations: [], cost: 0 };
      cur.count += 1;
      cur.rated += 1;
      cur.sum += r.rating;
      if (r.durationMs !== null) cur.durations.push(r.durationMs);
      if (r.costUSD !== null) cur.cost += r.costUSD;
      map.set(key, cur);
    }
    return [...map.entries()]
      .map(([model, v]) => ({
        model,
        count: v.count,
        avg: v.sum / v.rated,
        avgDuration: v.durations.length ? v.durations.reduce((a, b) => a + b, 0) / v.durations.length : null,
        cost: v.cost,
      }))
      .sort((a, b) => b.avg - a.avg);
  }, [rated]);

  const best = rated.length > 0 ? [...rated].sort((a, b) => b.rating - a.rating || a.index - b.index)[0] : null;
  // 排序接口要求「0..n-1 的完整排列」，不能只提交已评分项：
  // 未评分项按原顺序排在已评分项之后，否则任何「部分评分」的项目都会 400。
  const sortOrder = [...rows]
    .sort((a, b) => b.rating - a.rating || a.index - b.index)
    .map((r) => r.index);

  function exportCsv() {
    const header = ['位置', '标题', '模型', '版本', '评分', '生成时间', '耗时(秒)', '成本(USD)', '优点', '缺点', '备注', '标签', 'Prompt'];
    const lines = [header.join(',')];
    for (const r of [...rows].sort((a, b) => b.rating - a.rating || a.index - b.index)) {
      lines.push(
        [
          r.index + 1,
          r.title,
          r.model,
          r.version,
          r.rating || '',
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
    // 带 BOM，Excel 打开中文不乱码
    const blob = new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omnicompare-eval-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[86vh] overflow-y-auto border-border bg-card text-card-foreground sm:max-w-[38rem]">
        <DialogHeader>
          <DialogTitle>评测汇总</DialogTitle>
          <DialogDescription>
            已评测 {rated.length} / {rows.length} 条。平均分只统计打过分的条目；未评分的条目保持原展示。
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

            {byModel.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-border">
                <table className="w-full text-[12px]">
                  <thead className="bg-muted/50 text-left text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">模型</th>
                      <th className="px-2 py-2 text-right font-medium">条目</th>
                      <th className="px-2 py-2 text-right font-medium">平均分</th>
                      <th className="px-2 py-2 text-right font-medium">平均耗时</th>
                      <th className="px-3 py-2 text-right font-medium">总成本</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byModel.map((m) => (
                      <tr key={m.model} className="border-t border-border/70">
                        <td className="max-w-[12rem] truncate px-3 py-2">{m.model}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{m.count}</td>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums">{m.avg.toFixed(1)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                          {m.avgDuration !== null ? formatDuration(m.avgDuration) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {m.cost > 0 ? `$${m.cost.toFixed(4)}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid gap-1.5">
              <p className="text-[12px] font-medium text-muted-foreground">按评分排列</p>
              <ul className="grid gap-1">
                {[...rows]
                  .sort((a, b) => b.rating - a.rating || a.index - b.index)
                  .map((r) => (
                    <li
                      key={r.index}
                      className="flex items-center gap-2 rounded-md border border-border/60 px-2.5 py-1.5 text-[12px]"
                    >
                      <span className="w-6 shrink-0 tabular-nums text-muted-foreground">{r.index + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{r.title}</span>
                      {r.model && <span className="hidden max-w-[7rem] shrink-0 truncate text-muted-foreground sm:inline">{r.model}</span>}
                      <span className={cn('inline-flex shrink-0 items-center gap-0.5 tabular-nums', r.rating > 0 ? 'text-amber-500' : 'text-muted-foreground/50')}>
                        <Star className={cn('h-3 w-3', r.rating > 0 && 'fill-amber-400 text-amber-400')} aria-hidden />
                        {r.rating > 0 ? r.rating : '—'}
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
              title={sortOrder.length < 2 ? '至少需要两个已评分条目' : '按评分从高到低重排内容位置'}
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
