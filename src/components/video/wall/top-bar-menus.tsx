'use client';

/**
 * 顶栏设置面板（纯展示 + 回调）：
 * - PlaybackMenu：循环 / 静音 / 倍速 / 背景音乐 / 归零备场
 * - TitleMenu：标题显隐 + 对齐 / 位置 / 字号 / 粗细 / 颜色
 * - FillMenu：黑边填充方式
 * - WatermarkMenu：防伪水印完整设置
 *
 * 这些入口都有多个子设置，统一使用 SettingsPopover（持续打开、单面板互斥），
 * 不再使用 DropdownMenu —— 菜单项的「选中即关闭」语义不适合连续调参。
 * 状态全部由 VideoWall / TopBar 持有经 props 传入（s = WallSettings 快照）。
 */
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  Crop,
  Droplets,
  Expand,
  Layers,
  Minus,
  Music,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Stamp,
  Type,
  Volume2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  LETTERBOX_FILLS,
  ManifestSettings,
  TITLE_ALIGNS,
  TITLE_COLOR_DEFAULT,
  TITLE_COLOR_PALETTE,
  TITLE_FONT_DEFAULT,
  TITLE_FONT_MAX,
  TITLE_FONT_MIN,
  TITLE_FONT_PRESETS,
  TITLE_POSITIONS,
  TITLE_WEIGHT_MAX,
  TITLE_WEIGHT_MIN,
  TITLE_WEIGHT_PRESETS,
  TITLE_WEIGHT_STEP,
  WATERMARK_COLORS,
  WATERMARK_FONT_MAX,
  WATERMARK_FONT_MIN,
  WATERMARK_OPACITY_MAX,
  WATERMARK_OPACITY_MIN,
  WATERMARK_SPEEDS,
} from '@/lib/types';
import { ctlBtn } from './shared';
import { SettingsPanelControl, SettingsPopover } from './settings-popover';
import { WallSettings } from './use-wall-settings';

/** 设置类面板的公共 props（settings 快照 + 服务端提交通道 + 单面板互斥控制） */
interface MenuBase {
  s: WallSettings;
  updateSettings: (partial: Partial<ManifestSettings>) => Promise<void>;
  control: SettingsPanelControl;
}

/* ============================== 面板内通用控件 ============================== */

function PanelSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-3 border-t border-border/60 pt-3 first:mt-0 first:border-t-0 first:pt-0">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground">{title}</p>
        {hint && <span className="text-[10px] text-muted-foreground/70">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function ToggleRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <span
        aria-hidden
        className={cn(
          'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
          checked
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-border bg-background text-transparent',
        )}
      >
        <Check className="h-3 w-3" strokeWidth={3} />
      </span>
      <span className="min-w-0 flex-1">{label}</span>
      {hint && <span className="shrink-0 text-[10px] text-muted-foreground/70">{hint}</span>}
    </button>
  );
}

function ChoiceButton({
  active,
  onClick,
  title,
  children,
  className,
}: {
  active: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={cn(
        'inline-flex h-8 items-center justify-center gap-1 rounded-md border px-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
        active
          ? 'border-primary bg-primary/15 text-primary'
          : 'border-border bg-muted/40 text-muted-foreground hover:border-muted-foreground/40 hover:text-foreground',
        className,
      )}
    >
      {children}
    </button>
  );
}

function RangeLine({
  label,
  value,
  children,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="px-1 py-1">
      <div className="mb-1 flex items-center justify-between text-[12px] text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">{value}</span>
      </div>
      {children}
    </div>
  );
}

/** 字重档位的中文名（面板展示用） */
const WEIGHT_LABELS: Record<number, string> = {
  100: '纤细',
  200: '特细',
  300: '细体',
  400: '常规',
  500: '中等',
  600: '半粗',
  700: '粗体',
  800: '特粗',
  900: '黑体',
};

function weightLabel(w: number): string {
  return WEIGHT_LABELS[w] ?? `${w}`;
}

/* ============================== 播放下拉 ============================== */

export function PlaybackMenu({
  s,
  updateSettings,
  control,
  patchLocal,
  onResetAll,
  onBgmClick,
  bgmUploading,
  onRemoveBgm,
}: MenuBase & {
  patchLocal: (partial: Partial<WallSettings>) => void;
  onResetAll: (play: boolean) => void;
  onBgmClick: () => void;
  bgmUploading: boolean;
  onRemoveBgm: () => void;
}) {
  return (
    <SettingsPopover
      id="playback"
      control={control}
      trigger={
        <button
          type="button"
          className={cn(ctlBtn, 'border-border bg-card text-foreground/90 hover:bg-accent hover:text-accent-foreground')}
          title="循环播放、全部静音、播放速度与背景音乐（面板保持打开）"
          aria-label="播放设置"
        >
          <Play className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">播放</span>
          <span className="inline-block min-w-[3ch] text-center text-[11px] font-semibold tabular-nums text-primary">
            {s.rate}×
          </span>
        </button>
      }
    >
      <PanelSection title="播放行为">
        <div className="space-y-0.5">
          <ToggleRow checked={s.loop} onChange={(v) => void updateSettings({ loop: v })} label="循环播放" />
          <ToggleRow
            checked={s.mutedAll}
            onChange={(v) => void updateSettings({ muted: v })}
            label="全部静音"
            hint="视频原声"
          />
        </div>
      </PanelSection>

      <PanelSection title="播放速度" hint={`${s.rate}×`}>
        <div className="grid grid-cols-5 gap-1">
          {[0.5, 1, 1.25, 1.5, 2].map((r) => (
            <ChoiceButton
              key={r}
              active={r === s.rate}
              onClick={() => void updateSettings({ playbackRate: r })}
              title={r === 1 ? '常速' : `${r} 倍速`}
              className="tabular-nums"
            >
              {r === 1 ? '1×' : r}
            </ChoiceButton>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="背景音乐" hint={s.bgm ? '已设置' : '未设置'}>
        {s.bgm ? (
          <>
            <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/30 px-2 py-1.5 text-[11px] text-muted-foreground">
              <Music className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate" title={s.bgm.originalName}>
                {s.bgm.originalName}
              </span>
            </div>
            <RangeLine label={<span className="flex items-center gap-1"><Volume2 className="h-3.5 w-3.5" aria-hidden />音量</span>} value={`${s.bgmVolume}%`}>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={s.bgmVolume}
                onChange={(e) => patchLocal({ bgmVolume: Number(e.target.value) })}
                onPointerUp={() => void updateSettings({ bgmVolume: s.bgmVolume })}
                onKeyUp={() => void updateSettings({ bgmVolume: s.bgmVolume })}
                aria-label="背景音乐音量"
                className="w-full accent-[var(--primary)]"
              />
            </RangeLine>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <ChoiceButton active={false} onClick={onBgmClick} title="更换背景音乐">
                <Music className="h-3.5 w-3.5" aria-hidden />
                {bgmUploading ? '上传中…' : '换一首'}
              </ChoiceButton>
              <ChoiceButton active={false} onClick={onRemoveBgm} title="移除背景音乐" className="text-destructive">
                移除
              </ChoiceButton>
            </div>
          </>
        ) : (
          <ChoiceButton
            active={false}
            onClick={onBgmClick}
            title="上传背景音乐：支持 mp3、wav、flac、m4a 等，50MB 内"
            className="w-full"
          >
            <Music className="h-3.5 w-3.5" aria-hidden />
            {bgmUploading ? '上传中…' : '上传背景音乐'}
          </ChoiceButton>
        )}
      </PanelSection>

      <PanelSection title="备场重置" hint="录屏前归零">
        <div className="grid grid-cols-2 gap-1.5">
          <ChoiceButton active={false} onClick={() => onResetAll(false)}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            归零并暂停
          </ChoiceButton>
          <ChoiceButton active={false} onClick={() => onResetAll(true)}>
            <Play className="h-3.5 w-3.5" aria-hidden />
            归零并播放
          </ChoiceButton>
        </div>
      </PanelSection>
    </SettingsPopover>
  );
}

/* ============================== 标题下拉 ============================== */

export function TitleMenu({ s, updateSettings, control, patchLocal }: MenuBase & {
  /** 本地即时更新（不发请求）：字号/字重滑块拖动预览、松手才提交 */
  patchLocal: (partial: Partial<WallSettings>) => void;
}) {
  return (
    <SettingsPopover
      id="title"
      control={control}
      trigger={
        <button
          type="button"
          className={cn(ctlBtn, 'border-border bg-card text-foreground/90 hover:bg-accent hover:text-accent-foreground')}
          title="标题与属性信息的显隐、位置、对齐、字号、粗细与颜色（面板保持打开）"
          aria-label="标题设置"
        >
          <Type className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">标题</span>
        </button>
      }
    >
      <PanelSection title="显示项">
        <div className="space-y-0.5">
          <ToggleRow checked={s.showTitles} onChange={(v) => void updateSettings({ showTitles: v })} label="显示标题" />
          <ToggleRow checked={s.showInfo} onChange={(v) => void updateSettings({ showInfo: v })} label="显示属性信息" />
          <ToggleRow checked={s.showIndex} onChange={(v) => void updateSettings({ showIndex: v })} label="显示位置编号" />
          <ToggleRow checked={s.showPrompt} onChange={(v) => void updateSettings({ showPrompt: v })} label="显示提示词" />
          <ToggleRow checked={s.showByline} onChange={(v) => void updateSettings({ showByline: v })} label="显示署名" />
        </div>
      </PanelSection>

      <PanelSection title="标题格式" hint="立即生效">
        <p className="mb-1 text-[11px] text-muted-foreground/80">对齐</p>
        <div className="grid grid-cols-3 gap-1">
          {TITLE_ALIGNS.map((a) => (
            <ChoiceButton
              key={a}
              active={a === s.titleAlign}
              onClick={() => void updateSettings({ titleAlign: a })}
              title={a === 'left' ? '居左' : a === 'right' ? '居右' : '居中'}
            >
              {a === 'left' ? (
                <AlignLeft className="h-3.5 w-3.5" aria-hidden />
              ) : a === 'right' ? (
                <AlignRight className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <AlignCenter className="h-3.5 w-3.5" aria-hidden />
              )}
              {a === 'left' ? '居左' : a === 'right' ? '居右' : '居中'}
            </ChoiceButton>
          ))}
        </div>

        <p className="mb-1 mt-3 text-[11px] text-muted-foreground/80">位置</p>
        <div className="grid grid-cols-3 gap-1">
          {TITLE_POSITIONS.map((p) => (
            <ChoiceButton
              key={p}
              active={p === s.titlePosition}
              onClick={() => void updateSettings({ titlePosition: p })}
              title={p === 'below' ? '内容下方' : p === 'above' ? '内容上方' : '内容顶部叠加'}
            >
              {p === 'overlay' ? (
                <Layers className="h-3.5 w-3.5" aria-hidden />
              ) : p === 'above' ? (
                <ArrowUpToLine className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden />
              )}
              {p === 'below' ? '下方' : p === 'above' ? '上方' : '叠加'}
            </ChoiceButton>
          ))}
        </div>

        <RangeLine label="字号" value={`${s.titleFontSize}px`}>
          <input
            type="range"
            min={TITLE_FONT_MIN}
            max={TITLE_FONT_MAX}
            step={1}
            value={s.titleFontSize}
            onChange={(e) => patchLocal({ titleFontSize: Number(e.target.value) })}
            onPointerUp={() => void updateSettings({ titleFontSize: s.titleFontSize })}
            onKeyUp={() => void updateSettings({ titleFontSize: s.titleFontSize })}
            aria-label="标题字号"
            className="w-full accent-[var(--primary)]"
          />
        </RangeLine>
        <div className="mt-1 grid grid-cols-4 gap-1">
          {TITLE_FONT_PRESETS.map((n) => (
            <ChoiceButton
              key={n}
              active={s.titleFontSize === n}
              onClick={() => void updateSettings({ titleFontSize: n })}
              className="tabular-nums"
            >
              {n}
            </ChoiceButton>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-[1fr_auto_1fr] gap-1">
          <ChoiceButton
            active={false}
            onClick={() => void updateSettings({ titleFontSize: Math.max(TITLE_FONT_MIN, s.titleFontSize - 1) })}
            title="减小字号"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden />
          </ChoiceButton>
          <ChoiceButton
            active={s.titleFontSize === TITLE_FONT_DEFAULT}
            onClick={() => void updateSettings({ titleFontSize: TITLE_FONT_DEFAULT })}
            title={`恢复默认 ${TITLE_FONT_DEFAULT}px`}
          >
            默认
          </ChoiceButton>
          <ChoiceButton
            active={false}
            onClick={() => void updateSettings({ titleFontSize: Math.min(TITLE_FONT_MAX, s.titleFontSize + 1) })}
            title="增大字号"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </ChoiceButton>
        </div>
      </PanelSection>

      <PanelSection title="标题粗细" hint={`${s.titleWeight} ${weightLabel(s.titleWeight)}`}>
        <input
          type="range"
          min={TITLE_WEIGHT_MIN}
          max={TITLE_WEIGHT_MAX}
          step={TITLE_WEIGHT_STEP}
          value={s.titleWeight}
          onChange={(e) => patchLocal({ titleWeight: Number(e.target.value) })}
          onPointerUp={() => void updateSettings({ titleWeight: s.titleWeight })}
          onKeyUp={() => void updateSettings({ titleWeight: s.titleWeight })}
          aria-label="标题字重"
          className="w-full accent-[var(--primary)]"
        />
        <div className="mt-2 grid grid-cols-5 gap-1">
          {TITLE_WEIGHT_PRESETS.map((w) => (
            <ChoiceButton
              key={w}
              active={s.titleWeight === w}
              onClick={() => void updateSettings({ titleWeight: w })}
              title={weightLabel(w)}
              className="px-0"
            >
              <span style={{ fontWeight: w }}>{weightLabel(w)}</span>
            </ChoiceButton>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="标题颜色" hint={s.titleColor === TITLE_COLOR_DEFAULT ? '跟随主题' : s.titleColor}>
        <div className="grid grid-cols-5 gap-2">
          {TITLE_COLOR_PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => void updateSettings({ titleColor: c })}
              aria-label={`标题颜色 ${c}`}
              aria-pressed={s.titleColor === c}
              title={c}
              className={cn(
                'flex h-7 items-center justify-center rounded-md border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                s.titleColor === c ? 'scale-105 border-primary ring-1 ring-primary' : 'border-border/70 hover:scale-105',
              )}
              style={{ background: c }}
            >
              {s.titleColor === c && <Check className="h-3.5 w-3.5 text-white drop-shadow" strokeWidth={3} aria-hidden />}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void updateSettings({ titleColor: TITLE_COLOR_DEFAULT })}
          aria-pressed={s.titleColor === TITLE_COLOR_DEFAULT}
          className={cn(
            'mt-1.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-md border text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
            s.titleColor === TITLE_COLOR_DEFAULT
              ? 'border-primary bg-primary/15 text-primary'
              : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground',
          )}
        >
          <Palette className="h-3.5 w-3.5" aria-hidden />
          跟随主题
        </button>
      </PanelSection>
    </SettingsPopover>
  );
}

/* ============================== 填充下拉 ============================== */

export function FillMenu({ s, updateSettings, control }: MenuBase) {
  return (
    <SettingsPopover
      id="fill"
      control={control}
      trigger={
        <button
          type="button"
          className={cn(ctlBtn, 'border-border bg-card text-foreground/90 hover:bg-accent hover:text-accent-foreground')}
          title="黑边填充方式：留黑边 / 模糊填充 / 铺满裁切（面板保持打开）"
          aria-label="黑边填充设置"
        >
          {s.letterboxFill === 'cover' ? (
            <Crop className="h-4 w-4" aria-hidden />
          ) : s.letterboxFill === 'blur' ? (
            <Droplets className="h-4 w-4" aria-hidden />
          ) : (
            <Expand className="h-4 w-4" aria-hidden />
          )}
          <span className="hidden sm:inline">填充</span>
          <span className="inline-block text-[11px] font-semibold text-primary">
            {s.letterboxFill === 'cover' ? '铺满' : s.letterboxFill === 'blur' ? '模糊' : '黑边'}
          </span>
        </button>
      }
    >
      <PanelSection title="黑边填充" hint="仅视频 / 图片">
        <div className="space-y-1">
          {LETTERBOX_FILLS.map((f) => {
            const active = f === s.letterboxFill;
            return (
              <button
                key={f}
                type="button"
                onClick={() => void updateSettings({ letterboxFill: f })}
                aria-pressed={active}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                  active
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/30 text-foreground/85 hover:bg-accent',
                )}
              >
                {f === 'cover' ? (
                  <Crop className="h-4 w-4 shrink-0" aria-hidden />
                ) : f === 'blur' ? (
                  <Droplets className="h-4 w-4 shrink-0" aria-hidden />
                ) : (
                  <Expand className="h-4 w-4 shrink-0" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">
                    {f === 'cover' ? '铺满裁切' : f === 'blur' ? '模糊填充' : '留黑边'}
                  </span>
                  <span className="block text-[10px] font-normal text-muted-foreground">
                    {f === 'cover' ? '等比放大铺满，裁掉超出部分' : f === 'blur' ? '同源画面放大模糊作背景' : '保持原始比例，不裁切'}
                  </span>
                </span>
                {active && <Check className="h-4 w-4 shrink-0" strokeWidth={3} aria-hidden />}
              </button>
            );
          })}
        </div>
      </PanelSection>
    </SettingsPopover>
  );
}

/* ============================== 水印下拉 ============================== */

export function WatermarkMenu({
  s,
  updateSettings,
  control,
  patchLocal,
  onEditText,
}: MenuBase & {
  patchLocal: (partial: Partial<WallSettings>) => void;
  onEditText: () => void;
}) {
  return (
    <SettingsPopover
      id="watermark"
      control={control}
      trigger={
        <button
          type="button"
          className={cn(
            ctlBtn,
            'border-violet-500/40 bg-violet-500/10 text-violet-600 hover:bg-violet-500/20 dark:text-violet-400',
          )}
          title="水印：防伪标志盖在视频区上方缓慢巡游（面板保持打开）"
          aria-label="水印设置"
        >
          <Stamp className="h-4 w-4" aria-hidden />
          <span>水印</span>
          {s.wmShow && <span className="h-1.5 w-1.5 rounded-full bg-violet-500 dark:bg-violet-400" aria-hidden />}
        </button>
      }
      contentClassName="w-[21rem]"
    >
      <PanelSection title="水印" hint={s.wmShow ? '已启用' : '未启用'}>
        <div className="space-y-0.5">
          <ToggleRow
            checked={s.wmShow}
            onChange={(v) => {
              void updateSettings({ showWatermark: v });
              /* 首次开启且还没设文字：直接带出文字编辑，避免空水印挂在屏幕上 */
              if (v && !s.wmText) onEditText();
            }}
            label="启用水印"
          />
        </div>
        <button
          type="button"
          onClick={onEditText}
          className="mt-1.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-border bg-muted/40 text-[12px] font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          水印文字…
        </button>
      </PanelSection>

      <PanelSection title="外观">
        <RangeLine label="字号" value={`${s.wmFontSize}px`}>
          <input
            type="range"
            min={WATERMARK_FONT_MIN}
            max={WATERMARK_FONT_MAX}
            step={1}
            value={s.wmFontSize}
            onChange={(e) => patchLocal({ wmFontSize: Number(e.target.value) })}
            onPointerUp={() => void updateSettings({ watermarkFontSize: s.wmFontSize })}
            onKeyUp={() => void updateSettings({ watermarkFontSize: s.wmFontSize })}
            aria-label="水印字号"
            className="w-full accent-[var(--primary)]"
          />
        </RangeLine>
        <RangeLine label="不透明度" value={`${s.wmOpacity}%`}>
          <input
            type="range"
            min={WATERMARK_OPACITY_MIN}
            max={WATERMARK_OPACITY_MAX}
            step={1}
            value={s.wmOpacity}
            onChange={(e) => patchLocal({ wmOpacity: Number(e.target.value) })}
            onPointerUp={() => void updateSettings({ watermarkOpacity: s.wmOpacity })}
            onKeyUp={() => void updateSettings({ watermarkOpacity: s.wmOpacity })}
            aria-label="水印不透明度"
            className="w-full accent-[var(--primary)]"
          />
        </RangeLine>
      </PanelSection>

      <PanelSection title="颜色深浅">
        <div className="grid grid-cols-3 gap-1">
          {WATERMARK_COLORS.map((c) => (
            <ChoiceButton
              key={c}
              active={s.wmColor === c}
              onClick={() => void updateSettings({ watermarkColor: c })}
            >
              {c === 'auto' ? '跟随主题' : c === 'white' ? '白' : '黑'}
            </ChoiceButton>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="巡游速度">
        <div className="grid grid-cols-3 gap-1">
          {WATERMARK_SPEEDS.map((sp) => (
            <ChoiceButton
              key={sp}
              active={s.wmSpeed === sp}
              onClick={() => void updateSettings({ watermarkSpeed: sp })}
            >
              {sp === 'slow' ? '慢' : sp === 'normal' ? '标准' : '快'}
            </ChoiceButton>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="字体">
        <div className="grid grid-cols-4 gap-1">
          {(['default', 'serif', 'hand', 'mono'] as const).map((f) => (
            <ChoiceButton
              key={f}
              active={s.wmFamily === f}
              onClick={() => void updateSettings({ watermarkFontFamily: f })}
              className="px-0"
            >
              {f === 'default' ? '默认' : f === 'serif' ? '衬线' : f === 'hand' ? '手写' : '等宽'}
            </ChoiceButton>
          ))}
        </div>
        <div className="mt-1.5">
          <ToggleRow
            checked={s.wmWeight === 'bold'}
            onChange={(v) => void updateSettings({ watermarkFontWeight: v ? 'bold' : 'normal' })}
            label="加粗"
          />
        </div>
      </PanelSection>
    </SettingsPopover>
  );
}
