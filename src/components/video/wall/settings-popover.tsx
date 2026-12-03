'use client';

/**
 * 顶栏设置面板的统一外壳。
 *
 * 顶栏的布局 / 播放 / 标题 / 填充 / 水印都是「多参数连续调整」场景：
 * - 由 TopBar 持有唯一的 openPanel，保证同一时间最多一个面板打开；
 * - 使用 Popover 而不是 DropdownMenu，点击选项不会因菜单选择语义自动关闭；
 * - 点击面板外部 / 再次点击触发按钮 / Esc 才关闭（Radix 统一处理）；
 * - 内容区限制在视口内并可滚动，窄屏不会被裁切。
 */
import * as React from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type SettingsPanelId = 'layout' | 'playback' | 'title' | 'fill' | 'watermark';

export interface SettingsPanelControl {
  openPanel: SettingsPanelId | null;
  setOpenPanel: React.Dispatch<React.SetStateAction<SettingsPanelId | null>>;
}

export function SettingsPopover({
  id,
  control,
  trigger,
  children,
  contentClassName,
}: {
  id: SettingsPanelId;
  control: SettingsPanelControl;
  trigger: React.ReactNode;
  children: React.ReactNode;
  contentClassName?: string;
}) {
  return (
    <Popover
      open={control.openPanel === id}
      onOpenChange={(open) => {
        control.setOpenPanel((prev) => {
          if (open) return id;
          return prev === id ? null : prev;
        });
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        data-settings-panel={id}
        align="end"
        side="bottom"
        sideOffset={8}
        collisionPadding={8}
        className={cn(
          'max-h-[calc(100dvh-6rem)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-xl border-border bg-card p-3 text-card-foreground shadow-xl',
          contentClassName,
        )}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
