'use client';

/**
 * 顶栏设置面板的统一外壳。
 *
 * 顶栏的布局 / 播放 / 标题 / 填充 / 水印都是「多参数连续调整」场景：
 * - 由 TopBar 持有唯一的 openPanel，保证同一时间最多一个弹窗打开；
 * - 使用 Dialog 而不是 Popover：居中弹窗、右上角关闭按钮、点四周遮罩关闭；
 * - 点击弹窗内部选项不会关闭，方便连续调参；Esc 也可关闭；
 * - 内容区限制在视口内并可滚动，窄屏不会被裁切。
 */
import * as React from 'react';
import { Crop, LayoutGrid, Play, Stamp, Type, X, type LucideIcon } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

export type SettingsPanelId = 'layout' | 'playback' | 'title' | 'fill' | 'watermark';

export interface SettingsPanelControl {
  openPanel: SettingsPanelId | null;
  setOpenPanel: React.Dispatch<React.SetStateAction<SettingsPanelId | null>>;
}

const PANEL_META: Record<
  SettingsPanelId,
  { title: string; description: string; icon: LucideIcon }
> = {
  layout: {
    title: '布局设置',
    description: '内容数量、行列排布与画框比例',
    icon: LayoutGrid,
  },
  playback: {
    title: '播放设置',
    description: '循环、静音、倍速与背景音乐',
    icon: Play,
  },
  title: {
    title: '标题设置',
    description: '标题显隐、对齐、字号、字重与颜色',
    icon: Type,
  },
  fill: {
    title: '填充设置',
    description: '黑边、模糊填充或铺满裁切',
    icon: Crop,
  },
  watermark: {
    title: '水印设置',
    description: '防伪水印文字、颜色与巡游速度',
    icon: Stamp,
  },
};

export function SettingsPopover({
  id,
  control,
  trigger,
  children,
}: {
  id: SettingsPanelId;
  control: SettingsPanelControl;
  trigger: React.ReactNode;
  children: React.ReactNode;
}) {
  const meta = PANEL_META[id];
  const Icon = meta.icon;

  return (
    <Dialog
      open={control.openPanel === id}
      onOpenChange={(open) => {
        control.setOpenPanel((prev) => {
          if (open) return id;
          return prev === id ? null : prev;
        });
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        data-settings-panel={id}
        showCloseButton={false}
        className="flex max-h-[78dvh] w-[calc(100vw-1.5rem)] max-w-[34rem] flex-col gap-0 overflow-hidden rounded-2xl border-border bg-card p-0 text-card-foreground shadow-2xl sm:max-w-[34rem]"
      >
        <DialogClose asChild>
          <button
            type="button"
            data-settings-close
            aria-label="关闭设置"
            className="absolute right-4 top-4 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </DialogClose>

        <DialogHeader className="shrink-0 border-b border-border/60 px-6 pb-4 pr-14 pt-6 text-left">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Icon className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-[15px] font-semibold leading-tight">{meta.title}</DialogTitle>
              <DialogDescription className="mt-1 text-[11px] leading-relaxed">
                {meta.description}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-4">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
