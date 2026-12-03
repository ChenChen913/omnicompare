'use client';

/**
 * 评测信息弹窗：Prompt / 模型 / 耗时 / 成本 / 1-5 星 / 优缺点 / 备注 / 标签。
 *
 * 交互约束（不打扰主内容）：
 * - 只在用户点卡片信息行的「评测」按钮时打开，不常驻占位
 * - 保存时只写评测字段（PATCH eval），不触碰标题、文件与布局
 * - 清空某字段即请求服务端删除该字段（null），不会留下空字符串
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Star, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { Slot } from '@/lib/types';
import { EVAL_TEXT_MAX } from '@/lib/eval';

export type EvalFormPatch = Record<string, string | number | string[] | null>;

function toLocalInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const EMPTY = {
  prompt: '',
  model: '',
  modelVersion: '',
  generatedAt: '',
  durationSec: '',
  costUSD: '',
  rating: 0,
  pros: '',
  cons: '',
  notes: '',
  tags: '',
};

export function EvalDialog({
  open,
  slot,
  index,
  onClose,
  onSave,
}: {
  open: boolean;
  slot: Slot | null;
  index: number;
  onClose: () => void;
  onSave: (index: number, patch: EvalFormPatch) => Promise<void>;
}) {
  const initial = useMemo(() => {
    const e = slot?.eval ?? null;
    if (!e) return EMPTY;
    return {
      prompt: e.prompt ?? '',
      model: e.model ?? '',
      modelVersion: e.modelVersion ?? '',
      generatedAt: toLocalInput(e.generatedAt),
      durationSec: typeof e.durationMs === 'number' ? String(+(e.durationMs / 1000).toFixed(2)) : '',
      costUSD: typeof e.costUSD === 'number' ? String(e.costUSD) : '',
      rating: e.rating ?? 0,
      pros: e.pros ?? '',
      cons: e.cons ?? '',
      notes: e.notes ?? '',
      tags: (e.tags ?? []).join(', '),
    };
  }, [slot]);

  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 每次打开都从服务端值重置，避免上一次编辑残留
  useEffect(() => {
    if (open) {
      setForm(initial);
      setError(null);
    }
  }, [open, initial]);

  const field = <K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  async function submit(clear = false) {
    if (saving) return;
    setSaving(true);
    setError(null);
    const text = (v: string) => (v.trim() ? v.trim() : null);
    const patch: EvalFormPatch = clear
      ? {
          prompt: null, model: null, modelVersion: null, generatedAt: null,
          durationMs: null, costUSD: null, rating: null, pros: null, cons: null,
          notes: null, tags: null,
        }
      : {
          prompt: text(form.prompt),
          model: text(form.model),
          modelVersion: text(form.modelVersion),
          generatedAt: form.generatedAt ? new Date(form.generatedAt).toISOString() : null,
          durationMs: form.durationSec.trim() ? Math.round(Number(form.durationSec) * 1000) : null,
          costUSD: form.costUSD.trim() ? Number(form.costUSD) : null,
          rating: form.rating > 0 ? form.rating : null,
          pros: text(form.pros),
          cons: text(form.cons),
          notes: text(form.notes),
          tags: form.tags.trim() ? form.tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean) : null,
        };
    try {
      await onSave(index, patch);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  const hasExisting = !!slot?.eval;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto border-border bg-card text-card-foreground sm:max-w-[34rem]">
        <DialogHeader>
          <DialogTitle>评测 · 位置 {index + 1}</DialogTitle>
          <DialogDescription>
            记录这条结果的生成条件与人工判断，用于横向比较不同模型；全部字段可选。
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-[12px] text-muted-foreground">
              模型
              <Input
                value={form.model}
                onChange={(e) => field('model', e.target.value)}
                maxLength={100}
                placeholder="如 GPT-5 / Claude"
              />
            </label>
            <label className="grid gap-1.5 text-[12px] text-muted-foreground">
              版本
              <Input
                value={form.modelVersion}
                onChange={(e) => field('modelVersion', e.target.value)}
                maxLength={100}
                placeholder="可选，如 2026-05"
              />
            </label>
          </div>

          <div className="grid gap-1.5">
            <span className="text-[12px] text-muted-foreground">人工评分</span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`${n} 星`}
                  aria-pressed={form.rating === n}
                  onClick={() => field('rating', form.rating === n ? 0 : n)}
                  className="rounded-md p-1 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <Star
                    className={cn(
                      'h-5 w-5',
                      n <= form.rating ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40',
                    )}
                    aria-hidden
                  />
                </button>
              ))}
              {form.rating > 0 && (
                <span className="ml-1 text-[12px] tabular-nums text-muted-foreground">{form.rating}/5</span>
              )}
            </div>
          </div>

          <label className="grid gap-1.5 text-[12px] text-muted-foreground">
            Prompt
            <textarea
              value={form.prompt}
              onChange={(e) => field('prompt', e.target.value)}
              maxLength={EVAL_TEXT_MAX}
              rows={3}
              placeholder="生成这条结果时使用的提示词"
              className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-[13px] leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-[12px] text-muted-foreground">
              生成耗时（秒）
              <Input
                type="number"
                min={0}
                step="0.1"
                value={form.durationSec}
                onChange={(e) => field('durationSec', e.target.value)}
                placeholder="可选"
              />
            </label>
            <label className="grid gap-1.5 text-[12px] text-muted-foreground">
              成本（USD）
              <Input
                type="number"
                min={0}
                step="0.0001"
                value={form.costUSD}
                onChange={(e) => field('costUSD', e.target.value)}
                placeholder="可选"
              />
            </label>
          </div>

          <label className="grid gap-1.5 text-[12px] text-muted-foreground">
            生成时间
            <Input
              type="datetime-local"
              value={form.generatedAt}
              onChange={(e) => field('generatedAt', e.target.value)}
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-[12px] text-muted-foreground">
              优点
              <textarea
                value={form.pros}
                onChange={(e) => field('pros', e.target.value)}
                maxLength={EVAL_TEXT_MAX}
                rows={2}
                className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-[13px] leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              />
            </label>
            <label className="grid gap-1.5 text-[12px] text-muted-foreground">
              缺点
              <textarea
                value={form.cons}
                onChange={(e) => field('cons', e.target.value)}
                maxLength={EVAL_TEXT_MAX}
                rows={2}
                className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-[13px] leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              />
            </label>
          </div>

          <label className="grid gap-1.5 text-[12px] text-muted-foreground">
            评测备注
            <textarea
              value={form.notes}
              onChange={(e) => field('notes', e.target.value)}
              maxLength={EVAL_TEXT_MAX}
              rows={2}
              className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-[13px] leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
            />
          </label>

          <label className="grid gap-1.5 text-[12px] text-muted-foreground">
            标签
            <Input
              value={form.tags}
              onChange={(e) => field('tags', e.target.value)}
              placeholder="用逗号分隔，最多 8 个"
            />
          </label>

          {error && (
            <p role="alert" className="text-[12px] text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <button
            type="button"
            onClick={() => void submit(true)}
            disabled={saving || !hasExisting}
            className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40"
            title={hasExisting ? '清除这条内容的全部评测信息' : '当前没有评测信息'}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            清除评测
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-4 text-[13px] font-medium transition-colors hover:bg-accent disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void submit(false)}
              disabled={saving}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {saving ? '保存中…' : '保存评测'}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
