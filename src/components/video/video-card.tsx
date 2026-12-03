'use client';

import { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Code2, Image as ImageIcon, ImagePlus, Loader2, Pause, Play, RefreshCw, Sparkles, Star, Trash2, UploadCloud } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  AspectRatio,
  LetterboxFill,
  Slot,
  TitleAlign,
  TitlePosition,
  TitleWeight,
  TITLE_COLOR_DEFAULT,
  TITLE_FONT_DEFAULT,
  TITLE_FONT_MAX,
  TITLE_WEIGHT_DEFAULT,
  aspectCss,
  aspectLabel,
  formatBytes,
} from '@/lib/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface VideoCardProps {
  slot: Slot;
  uploading: boolean;
  /** 上传进度 0-99（fetch 无法给出进度，父级用 XHR 上报）；undefined = 未知/未开始 */
  uploadPercent?: number;
  loop: boolean;
  muted: boolean;
  /** 侧栏「当前窗格列表」点击定位时的高亮态 */
  highlighted?: boolean;
  /** 全局内容比例（蓝图 §13）；单卡覆盖由 slot.aspectRatio 表达，null = 跟随全局 */
  globalAspect?: AspectRatio;
  /** 全局自定义比例宽高：仅当生效比例为 'custom' 时参与计算（缺省/非法回落 16:9） */
  globalCustomRatio?: { w: number; h: number };
  /** 全局标题显隐：false 时隐藏标题输入框（蓝图 §13） */
  showTitles?: boolean;
  /** 全局属性信息显隐：false 时隐藏标题下方信息行（文件名/大小/比例/操作） */
  showInfo?: boolean;
  /** 全局位置编号显隐：false 时隐藏左上角数字角标（仅视觉隐藏，拖拽手柄能力保留，截图更干净） */
  showIndex?: boolean;
  /** 专注模式（studio/focus）：本卡视频播放中永不显示原生控件（录屏画面干净）；
   *  暂停时仍可 hover 调出操作。工作室模式不受限：hover 即显示 */
  focusMode?: boolean;
  /** 锁定视频控件（录屏模式，顶栏「录屏」按钮）：true 时专注模式下 hover 也不显示控件 */
  lockControls?: boolean;
  /** 留白填充模式（Step C 扩展 cover）：base = 底色吸收；blur = 同内容模糊放大铺底；
   *  cover = 铺满裁切（object-cover，无黑边）；仅视频/图片生效，HTML 豁免 */
  letterboxFill?: LetterboxFill;
  /** 全局标题对齐（同步所有卡片）：left / center / right */
  titleAlign?: TitleAlign;
  /** 全局标题字号 px（同步所有卡片，TITLE_FONT_MIN~MAX） */
  titleFontSize?: number;
  /** 全局标题位置（同步所有卡片）：below = 内容下方（v1 行为）；above = 内容上方独立标题带（不遮内容）；
   *  overlay = 内容内部顶部叠加（三者排他） */
  titlePosition?: TitlePosition;
  /** 全局标题字重（同步所有卡片）：CSS font-weight 数值 100-900（步进 100） */
  titleWeight?: TitleWeight;
  /** 全局标题颜色（同步所有卡片）：'default' 或色板 hex；overlay 的 default 用白色+投影保可读 */
  titleColor?: string;
  /** 网页页面缩放百分比（同步所有 HTML 卡片，SCALE_STEPS 档位）：
   *  iframe 以放大 1/scale 的虚拟视口渲染页面再等比缩回卡片框，页面内容缩小后完整可见；
   *  100 = 原始行为（内容超出框时由 iframe 自行滚动/裁切） */
  htmlScale?: number;
  /** 「刷新全部页面」信号（纯 HTML 项目顶栏主动作）：数值变化时重载本卡 iframe；0 = 从未触发 */
  refreshSignal?: number;
  /** HTML 挂起（专注模式备场）：true 时不挂载 iframe，等开始键再加载 */
  htmlSuspended?: boolean;
  /** 录制舞台标签（通常为模型名/标题）；null 不显示 */
  recordLabel?: string | null;
  /** HTML 播放控制命令（父级广播；id 变化才执行） */
  htmlCommand?: { id: number; action: 'pause' | 'play'; at?: number } | null;
  /** HTML 重载信号：tick 变化时重挂 iframe；hold=true 时加载完成后先备场再等统一 play */
  htmlReload?: { tick: number; hold: boolean };
  /** 运行时就绪（父级用它做「同步开始」屏障） */
  onHtmlReady?: (index: number) => void;
  /** 运行时能力上报（GIF/`<img>` SVG 等不可暂停页面用于 UI 标注） */
  onHtmlCaps?: (index: number, caps: HtmlCaps) => void;
  /** 单卡比例覆盖变更（null = 恢复跟随全局）；未传则不显示覆盖控件 */
  onAspectOverride?: (index: number, ar: AspectRatio | null) => void;
  /** 打开该卡片的评测/评分弹窗；未传则不显示评测入口 */
  onOpenEval?: (index: number) => void;
  /** 页面级拖拽导入进行中（用于在 iframe 上方临时铺一层可落放的护盾） */
  dragActive?: boolean;
  /** 拖拽排序手柄属性（dnd-kit attributes+listeners 合并后传入；
   * 不传 = 不参与排序（空位卡片），角标保持纯展示） */
  dragHandle?: React.HTMLAttributes<HTMLSpanElement> | null;
  /** 本卡片正在被拖拽（蓝图 §14：scale 1.02 + 阴影） */
  isDragging?: boolean;
  /** 处理文件（可多个）：拖到空位时 primarySlot 指向该位置，第一个文件精确落入；
   *  拖到已占用卡片时 primarySlot 不传，文件按「空位优先」顺序放入（绝不覆盖已有内容），
   *  替换已有内容请使用卡片信息行的「替换」按钮 */
  onFiles: (files: File[], primarySlot?: number) => void;
  onTitleChange: (slotIndex: number, title: string) => void;
  /** 上传/替换卡片图标（above 标题带头像）：单个小图片文件；未传则头像不可设置 */
  onIconFiles?: (file: File, slotIndex: number) => void;
  /** 移除卡片图标（连同服务端文件）：未传则头像不可移除 */
  onIconRemove?: (slotIndex: number) => void;
  /** 按当前标题重新匹配模型图标（显式覆盖 manual/off）：未传则不显示该菜单项 */
  onIconAuto?: (slotIndex: number) => void;
  onClear: (slotIndex: number) => void;
  setVideoRef: (index: number, el: HTMLVideoElement | null) => void;
}

type HtmlStatus = 'loading' | 'ready' | 'error';

/** 运行时上报的页面能力（决定 UI 是否标注"仅重来"） */
export interface HtmlCaps {
  canvas: boolean;
  media: number;
  smil: number;
  animations: number;
  shadow: number;
  gif: number;
  svgImage: number;
}

/** iframe 加载超时（毫秒）：超时仍未 onload 判定为失败（BLUEPRINT §10） */
const HTML_LOAD_TIMEOUT = 15000;

/** above 标题带头像框宽度硬上限（px）：超宽横幅 logo 到此封顶，保证标题输入区保底宽度 */
const ICON_BOX_MAX_W = 208;
/** above 标题带头像框高度下限（px）：字号很小时也保持可点击的舒展尺寸（上限复用 TITLE_FONT_MAX） */
const ICON_BOX_MIN_H = 48;

/**
 * 单格卡片：视频/图片/HTML 三种内容形态的展示与交互。
 * 包裹 memo：十二张卡片的墙中，任意全局 state（水印不透明度拖动、高亮等）变化
 * 都会触发整个墙重渲染——memo 后 props 未变的卡片（公共 props 全部引用稳定）
 * 直接跳过重渲，只有自身 state（hover/上传中/标题）变化的卡片重渲。
 */
export const VideoCard = memo(function VideoCard({
  slot,
  uploading,
  uploadPercent,
  loop,
  muted,
  highlighted,
  dragActive,
  dragHandle,
  isDragging,
  globalAspect = 'original',
  globalCustomRatio,
  showTitles = true,
  showInfo = true,
  showIndex = true,
  focusMode = false,
  lockControls = false,
  letterboxFill = 'base',
  htmlScale = 100,
  titleAlign = 'center',
  titleFontSize = TITLE_FONT_DEFAULT,
  titlePosition = 'below',
  titleWeight = TITLE_WEIGHT_DEFAULT,
  titleColor = TITLE_COLOR_DEFAULT,
  refreshSignal = 0,
  htmlSuspended = false,
  recordLabel = null,
  htmlCommand = null,
  htmlReload,
  onHtmlReady,
  onHtmlCaps,
  onAspectOverride,
  onOpenEval,
  onFiles,
  onTitleChange,
  onIconFiles,
  onIconRemove,
  onIconAuto,
  onClear,
  setVideoRef,
}: VideoCardProps) {
  const { index, title, video } = slot;
  const isHtml = slot.kind === 'html' && !!slot.html;
  const htmlFile = slot.html ?? null;
  const isImage = slot.kind === 'image' && !!slot.image;
  const imageFile = slot.image ?? null;
  /** 卡片图标（above 标题带头像）：空位/未设置为 null */
  const iconFile = slot.icon ?? null;
  const [dragOver, setDragOver] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [imageError, setImageError] = useState(false);
  /** 图标加载失败（文件缺失/损坏）：回落到上传占位，不挂死图 */
  const [iconError, setIconError] = useState(false);
  /** 鼠标是否悬停在内容区上：原生控件（进度条/播放键等）仅在悬停时挂载，默认隐式 */
  const [hovered, setHovered] = useState(false);
  /** 本卡视频是否正在播放（play/pause 事件驱动）：配合 focusMode 决定控件显隐 */
  const [selfPlaying, setSelfPlaying] = useState(false);
  const [prevFilename, setPrevFilename] = useState(video?.filename);
  const [prevImageName, setPrevImageName] = useState(imageFile?.filename);
  const [prevIconName, setPrevIconName] = useState(iconFile?.filename);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** 图标选择框（与内容选择框独立：accept 收窄到图片） */
  const iconInputRef = useRef<HTMLInputElement>(null);
  /** overlay 标题条：展示态（点击进入编辑）⇄ 编辑态（失焦退出）；below/above/overlay 三态排他，textareaRef 复用 */
  const [overlayEditing, setOverlayEditing] = useState(false);
  /** 主视频本地引用（父级 setVideoRef 之外的副本，用于同步模糊背景层，Step C） */
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);

  /* ---------- 标题样式派生（below/above/overlay 共用一套全局格式，保证模式切换视觉连续） ---------- */
  const overlayMode = showTitles && titlePosition === 'overlay';
  const aboveMode = showTitles && titlePosition === 'above';
  const belowMode = showTitles && titlePosition === 'below';
  const titleColorCss = titleColor !== TITLE_COLOR_DEFAULT ? titleColor : undefined;

  /** 头像/图标展示框（above 标题带）：高度随标题字号自适应（约一行文字高，48~96px 与字号上限同频）；
   *  宽度不定死——按图片原始宽高比自动伸展，object-contain 完整显示不裁切（宽幅 logo 不再被裁掉） */
  const iconBoxSize = Math.min(TITLE_FONT_MAX, Math.max(ICON_BOX_MIN_H, Math.round(titleFontSize * 1.5)));
  const iconRenderable = !!iconFile && !iconError;

  /** 把主视频的播放态镜像到模糊背景层（播放/暂停/拖动/倍速/换源）；失败静默。
   *  顺带驱动 selfPlaying：onPlay/onPause 都会路过这里 */
  const syncBgFromMain = useCallback(() => {
    const main = localVideoRef.current;
    setSelfPlaying(!!main && !main.paused);
    const bg = bgVideoRef.current;
    if (!main || !bg) return;
    try {
      bg.playbackRate = main.playbackRate;
      if (Math.abs(bg.currentTime - main.currentTime) > 0.35) {
        bg.currentTime = main.currentTime;
      }
      if (main.paused) {
        bg.pause();
      } else {
        void bg.play().catch(() => {});
      }
    } catch {
      /* 元数据未就绪时设置 currentTime 会拑错，忽略 */
    }
  }, []);

  /* ---------- HTML 状态机：loading → ready（onload）/ error（onerror 或 15s 超时） ---------- */
  const [htmlStatus, setHtmlStatus] = useState<HtmlStatus>('loading');
  const [iframeNonce, setIframeNonce] = useState(0);
  const [prevHtmlName, setPrevHtmlName] = useState<string | undefined>(undefined);
  /** 播放控制：运行时就绪 / 暂停态 / 能力（GIF、`<img>` SVG 等不可暂停） */
  const [htmlPaused, setHtmlPaused] = useState(false);
  const [htmlCaps, setHtmlCaps] = useState<HtmlCaps | null>(null);
  /** 本次挂载是否备场（hold=1）：父级「同步开始」时先播到 warm 再冻结 */
  const [htmlHold, setHtmlHold] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // 挂载期稳定的 token（useId 在 SSR/CSR 一致，避免 iframe src 水合不匹配）。
  // 父页面只认 source === iframe.contentWindow 且 token 匹配的消息。
  const htmlToken = useId();

  // 切换 HTML 文件时在渲染期重置状态（React 推荐模式，避免额外 effect）
  if (prevHtmlName !== htmlFile?.filename) {
    setPrevHtmlName(htmlFile?.filename);
    setHtmlStatus('loading');
  }

  // loading 状态下启动超时计时；就绪/出错/重挂载后重置
  useEffect(() => {
    if (!isHtml || htmlStatus !== 'loading') return;
    const timer = setTimeout(() => setHtmlStatus('error'), HTML_LOAD_TIMEOUT);
    return () => clearTimeout(timer);
  }, [isHtml, htmlStatus, htmlFile?.filename, iframeNonce]);

  /** 重试：换 key 强制重挂载 iframe，重新走一遍 loading → ready/error */
  const retryHtml = useCallback(() => {
    setHtmlStatus('loading');
    setIframeNonce((n) => n + 1);
  }, []);

  /** 顶栏「刷新全部」信号：渲染期检测变化并重置状态（React 推荐模式，避免 effect 级联渲染）。
   *  signal=0 为初始值不触发；isHtml/文件名变化有各自的重置逻辑，不在此叠加 */
  const [prevRefreshSignal, setPrevRefreshSignal] = useState(refreshSignal);
  if (prevRefreshSignal !== refreshSignal) {
    setPrevRefreshSignal(refreshSignal);
    if (isHtml && refreshSignal !== 0) {
      setHtmlStatus('loading');
      setHtmlHold(false);
      setIframeNonce((n) => n + 1);
    }
  }

  /** 父级「同步开始 / 重来」：tick 变化时重挂载；hold=true 时先备场，等统一 play */
  const reloadTick = htmlReload?.tick ?? 0;
  const [prevReloadTick, setPrevReloadTick] = useState(reloadTick);
  if (prevReloadTick !== reloadTick) {
    setPrevReloadTick(reloadTick);
    if (isHtml) {
      setHtmlStatus('loading');
      setHtmlPaused(false);
      setHtmlHold(!!htmlReload?.hold);
      setIframeNonce((n) => n + 1);
    }
  }

  /** 运行时消息：ready / paused / resumed / capabilities；source 与 token 双重校验 */
  useEffect(() => {
    if (!isHtml) return;
    function onMessage(e: MessageEvent) {
      const d = e.data as { __oc?: number; token?: string; type?: string; data?: unknown } | null;
      if (!d || d.__oc !== 1 || d.token !== htmlToken) return;
      if (iframeRef.current?.contentWindow !== e.source) return;
      if (d.type === 'ready') {
        setHtmlPaused(false);
        onHtmlReady?.(index);
      } else if (d.type === 'paused') {
        setHtmlPaused(true);
      } else if (d.type === 'resumed') {
        setHtmlPaused(false);
      } else if (d.type === 'capabilities') {
        setHtmlCaps(d.data as HtmlCaps);
        onHtmlCaps?.(index, d.data as HtmlCaps);
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isHtml, htmlToken, index, onHtmlReady, onHtmlCaps]);

  /** 父级广播的暂停/继续：id 变化才执行，避免重复下发给同一状态 */
  useEffect(() => {
    if (!isHtml || !htmlCommand) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      { __oc: 1, token: htmlToken, action: htmlCommand.action, at: htmlCommand.at },
      '*',
    );
  }, [isHtml, htmlCommand, htmlToken]);

  /* ---------- 视频/图片/图标错误状态：切换文件时重置 ---------- */
  if (prevFilename !== video?.filename) {
    setPrevFilename(video?.filename);
    setVideoError(false);
  }
  if (prevImageName !== imageFile?.filename) {
    setPrevImageName(imageFile?.filename);
    setImageError(false);
  }
  if (prevIconName !== iconFile?.filename) {
    setPrevIconName(iconFile?.filename);
    setIconError(false);
  }

  // 标题输入框自动增高：聚焦时完全展开（长标题编辑全可见），失焦时收折到约 4 行；
  // 配合 no-scrollbar，任何情况下都不会出现滚动条；titlePosition 入依赖：
  // 位置切换时 textarea 换位重挂，重挂后需要立即重算高度（否则多行标题被 rows=1 裁剪）
  const recalcHeight = useCallback((expand: boolean) => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = expand ? `${ta.scrollHeight}px` : `${Math.min(ta.scrollHeight, 88)}px`;
  }, []);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const focused = document.activeElement === ta;
    recalcHeight(focused);
  }, [title, titleFontSize, titlePosition, recalcHeight]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    // 已占用卡片不再作为替换目标：文件按「空位优先」顺序放入，绝不覆盖已有内容；
    // 拖到空位时仍精确落入该位置。替换已有内容请走信息行的「替换」按钮（显式意图）
    const occupied = !!(video || htmlFile || imageFile);
    onFiles(files, occupied ? undefined : index);
  };

  // 生效比例：单卡覆盖优先，否则全局；比例只控制卡片框，内容恒 object-contain（蓝图 §13 铁律）
  const effectiveAspect = slot.aspectRatio ?? globalAspect;
  // 'custom' 时用全局自定义宽高（单卡只覆盖档位，不单独设宽高）；缺失/非法由 aspectCss 回落 16:9
  const boxAspect = aspectCss(effectiveAspect, globalCustomRatio);

  /** 网页页面缩放比（0.33~1）：iframe 虚拟视口放大倍数的倒数；100% → 1（原始行为） */
  const htmlScaleRatio = Math.min(Math.max(htmlScale, 1), 100) / 100;

  const isBundle = isHtml && slot.bundle === true;
  const htmlSrc = htmlFile
    ? isBundle
      ? `/api/bundles/${encodeURIComponent(htmlFile.filename)}/index.html`
      : `/api/files/${encodeURIComponent(htmlFile.filename)}`
    : undefined;
  const src = video
    ? `/api/files/${encodeURIComponent(video.filename)}`
    : isBundle
      ? htmlSrc
      : htmlFile
        ? `/api/files/${encodeURIComponent(htmlFile.filename)}`
        : imageFile
          ? `/api/files/${encodeURIComponent(imageFile.filename)}`
          : undefined;
  const displayName = video?.originalName ?? htmlFile?.originalName ?? imageFile?.originalName ?? '';
  const displaySize = video?.size ?? htmlFile?.size ?? imageFile?.size ?? 0;

  /** HTML iframe 地址：带本次挂载的 token 与 hold 标记（hold=1 时加载后先备场） */
  const iframeSrc = htmlSrc
    ? `${htmlSrc}${htmlSrc.includes('?') ? '&' : '?'}oc_token=${encodeURIComponent(htmlToken)}&oc_hold=${htmlHold ? '1' : '0'}`
    : undefined;

  /** below/above 模式共用的标题编辑框（常驻可编辑 textarea，与 overlay 展示态排他；
   *  below 渲染在内容下方信息区，above 渲染在内容上方高级标题带内，两处互斥复用同一元素与 textareaRef；
   *  above 变体去底色融入标题带（hover 才浮出淡底），below 保持原有的嵌入式外观 */
  const titleTextarea = (
    <textarea
      ref={textareaRef}
      rows={1}
      value={title}
      maxLength={100}
      onChange={(e) => onTitleChange(index, e.target.value)}
      onFocus={() => recalcHeight(true)}
      onBlur={() => recalcHeight(false)}
      placeholder="给内容起个标题，或写点介绍…"
      aria-label={`位置 ${index + 1} 的标题与介绍`}
      style={{
        textAlign: titleAlign,
        fontSize: `${titleFontSize}px`,
        fontWeight: titleWeight,
        ...(titleColorCss ? { color: titleColorCss } : {}),
      }}
      className={cn(
        'no-scrollbar w-full resize-none overflow-hidden rounded-lg border border-transparent px-2.5 py-1.5 leading-snug text-foreground placeholder:text-muted-foreground/50 transition-colors focus:outline-none',
        aboveMode
          ? 'bg-transparent hover:bg-muted/40 focus:bg-muted/50 focus:border-ring/50'
          : 'bg-muted/40 focus:border-ring focus:bg-muted/60',
      )}
    />
  );

  // 文件选择框按当前卡片状态收窄类型：空位全类型都收，已放置按类型收
  const accept = isHtml
    ? '.html,.htm,text/html,.zip,application/zip'
    : isImage
      ? 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/bmp,image/avif'
      : video
        ? 'video/mp4,video/*'
        : 'video/mp4,video/*,.html,.htm,.zip,image/png,image/jpeg,image/gif,image/webp,image/svg+xml';

  return (
    <article
      id={`slot-card-${index}`}
      className={cn(
        'group relative flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-card shadow-lg shadow-black/10 transition-all duration-200',
        dragOver
          ? 'scale-[1.015] border-primary/80 bg-primary/5 ring-2 ring-primary/40'
          : 'border-border hover:border-muted-foreground/40',
        highlighted && 'border-primary/60 ring-2 ring-primary/70',
        isDragging && 'scale-[1.02] border-primary/70 shadow-2xl shadow-primary/25 ring-2 ring-primary/50',
      )}
    >
      {/* 位置角标：兼作拖拽排序手柄（有 dragHandle 时可抓取，蓝图 §14）。
          showIndex=false 时仅视觉隐藏（opacity-0）：拖拽/键盘能力保留，界面与截图更干净。
          above 模式不在此渲染：角标改为内联进高级标题带行首（排行榜式「序号+头像+名称」），
          避免绝对定位角标压在标题带头像上 */}
      {!aboveMode && (
        <span
          {...(dragHandle ?? {})}
          aria-hidden={dragHandle ? undefined : true}
          title={dragHandle ? '拖动调整顺序' : undefined}
          className={cn(
            'absolute left-2.5 top-2.5 z-20 rounded-md border border-white/10 bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-300 backdrop-blur-sm',
            dragHandle &&
              'cursor-grab touch-none select-none hover:border-primary/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:cursor-grabbing',
            !showIndex && 'opacity-0',
          )}
        >
          {index + 1}
        </span>
      )}

      {/* above 标题行（titlePosition='above'）：内容上方独立标题区，不遮内容、不占内容比例。
          排行榜式布局：内联序号角标（兼拖拽手柄）+ 内容头像（可上传/替换/移除）+ 标题输入区；
          视觉：无框贴边——不做卡片式条体（无底色/描边/圆角/阴影），整行与卡片背景融为
          一体；外缘仅留 6px 微边距（再小会被卡片 rounded-2xl 圆角裁切角标，用户要求
          边缘距离尽量小、视觉与内容区对齐）。data-above-title-bar 为 e2e 稳定选择钩子。
          头像仅在有内容时展示（图标依附于内容，空位隐藏）；标题空位也渲染（与 below 一致的编辑可供性） */}
      {aboveMode && (
        <div className="w-full shrink-0 px-1.5 pb-1 pt-1.5">
          <div data-above-title-bar className="flex w-full items-center gap-2">
            {/* 内联序号角标（above 模式专用）：兼作拖拽排序手柄，样式与非 above 的绝对定位角标一致 */}
            <span
              {...(dragHandle ?? {})}
              aria-hidden={dragHandle ? undefined : true}
              title={dragHandle ? '拖动调整顺序' : undefined}
              className={cn(
                'shrink-0 rounded-md border border-white/10 bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-300 backdrop-blur-sm',
                dragHandle &&
                  'cursor-grab touch-none select-none hover:border-primary/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:cursor-grabbing',
                !showIndex && 'opacity-0',
              )}
            >
              {index + 1}
            </span>

            {/* 内容头像/图标：高度随标题字号（48~96px），宽度按图片原始宽高比自动伸展 +
                object-contain 完整显示不裁切（各元素偏大的图/宽幅 logo 不再被裁掉），超宽图由
                max-width（208px 且不超标题带一半）封顶让位标题；
                有图时无底色/无描边/无裁切——与卡片背景融为一体（外表零线条约束，用户明确要求）；
                未上传时才显示带框占位（保留可点击的上传可供性），下拉菜单提供 上传/替换/移除。
                图标依附内容（空位不显示头像），替换内容不清除图标（模型头像跨视频保留） */}
            {(video || htmlFile || imageFile) && onIconFiles && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    disabled={uploading}
                    title={iconFile ? '内容图标：点击替换或移除' : '上传内容图标/头像（展示在标题左侧）'}
                    aria-label={`位置 ${index + 1} 的图标，${iconFile ? '点击替换或移除' : '点击上传'}`}
                    className={cn(
                      'group relative flex shrink-0 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50',
                      iconRenderable
                        ? // 有图：透明底、零描边、零裁切——与背景融为一体；hover 以降不透明度作
                          // 可点提示（非线条反馈）；rounded-lg 仅为键盘焦点环形状，不裁图
                          'rounded-lg bg-transparent transition-opacity hover:opacity-75'
                        : // 占位（未上传）：带底色+细描边的实体占位，保留可点击可供性
                          'overflow-hidden rounded-xl bg-muted ring-1 ring-border transition-shadow hover:ring-2 hover:ring-primary/60 dark:ring-white/15 dark:hover:ring-primary/70',
                    )}
                    style={{
                      height: iconBoxSize,
                      maxWidth: `min(${ICON_BOX_MAX_W}px, 50%)`,
                      // 占位态定宽方形；有图时宽度交给图片原始宽高比（auto）
                      ...(iconRenderable ? {} : { width: iconBoxSize }),
                    }}
                  >
                    {iconRenderable ? (
                      <img
                        src={`/api/files/${encodeURIComponent(iconFile.filename)}`}
                        alt=""
                        loading="lazy"
                        onError={() => setIconError(true)}
                        className="h-full w-auto max-w-full object-contain"
                      />
                    ) : (
                      <ImagePlus className="h-5 w-5 text-muted-foreground/70 transition-colors group-hover:text-muted-foreground" aria-hidden />
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[10rem] border-border bg-card">
                  {onIconAuto && (
                    <DropdownMenuItem
                      onClick={() => onIconAuto(index)}
                      disabled={uploading || !title.trim()}
                      title={title.trim() ? '按标题里的模型名重新匹配图标' : '先写标题再自动匹配'}
                      className="text-[13px]"
                    >
                      <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                      根据标题自动匹配
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={() => iconInputRef.current?.click()}
                    disabled={uploading}
                    className="text-[13px]"
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    {iconFile ? '替换图标…' : '上传图标…'}
                  </DropdownMenuItem>
                  {iconFile && onIconRemove && (
                    <DropdownMenuItem
                      onClick={() => onIconRemove(index)}
                      disabled={uploading}
                      className="text-[13px] text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                      移除图标
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* 标题输入区：占据剩余宽度，对齐/字号/字重/颜色随全局设置 */}
            <div className="min-w-0 flex-1">{titleTextarea}</div>
          </div>
        </div>
      )}

      {/* 内容区域：比例只控制卡片框（行内 aspect-ratio），视频 object-contain 不裁切；HTML 为沙箱 iframe */}
      <div
        style={{ aspectRatio: boxAspect }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className="relative w-full overflow-hidden bg-black"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
        }}
        onDrop={handleDrop}
      >
        {/* overlay 标题（titlePosition='overlay'，与下方标题排他）：内容顶部渐变底条，
            容器 pointer-events-none 不挡视频/iframe 交互，仅文字/编辑框可点；
            z-[15]：低于位置角标/拖拽护盾(z-20)与上传遮罩(z-30)，高于内容与错误遮罩(z-10)；
            左对齐时 pl-11 避开左上角位置角标（拖拽手柄），中/右对齐不受影响；
            overlay 模式下 HTML/图片类型徽标隐藏（顶部空间让给标题，信息行仍有完整信息） */}
        {overlayMode && (video || htmlFile || imageFile) && (
          <div
            className={cn(
              'pointer-events-none absolute inset-x-0 top-0 z-[15] flex items-start bg-gradient-to-b from-black/70 via-black/35 to-transparent pb-2 pt-1',
              titleAlign === 'left'
                ? showIndex
                  ? 'justify-start pl-11 pr-3'
                  : 'justify-start pl-3 pr-3' // 编号隐藏后不再需要避让角标
                : titleAlign === 'right'
                  ? 'justify-end pl-3 pr-3'
                  : 'justify-center px-3',
            )}
          >
            {overlayEditing ? (
              <textarea
                ref={textareaRef}
                rows={1}
                value={title}
                maxLength={100}
                autoFocus
                onChange={(e) => onTitleChange(index, e.target.value)}
                onBlur={() => setOverlayEditing(false)}
                onInput={(e) => {
                  const ta = e.currentTarget;
                  ta.style.height = 'auto';
                  ta.style.height = `${ta.scrollHeight}px`;
                }}
                placeholder="点击输入标题…"
                aria-label={`位置 ${index + 1} 的标题（叠加显示编辑）`}
                style={{
                  textAlign: titleAlign,
                  fontSize: `${titleFontSize}px`,
                  fontWeight: titleWeight,
                  color: titleColor !== TITLE_COLOR_DEFAULT ? titleColor : '#ffffff',
                  textShadow: '0 1px 4px rgba(0,0,0,0.7)',
                }}
                className="pointer-events-auto no-scrollbar min-w-0 flex-1 resize-none overflow-hidden rounded-md border border-dashed border-white/40 bg-black/30 px-1.5 py-0.5 leading-snug text-white placeholder:text-white/50 focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setOverlayEditing(true)}
                title="点击编辑标题"
                aria-label={`位置 ${index + 1} 的叠加标题，点击编辑`}
                style={{
                  fontSize: `${titleFontSize}px`,
                  fontWeight: titleWeight,
                  color: titleColor !== TITLE_COLOR_DEFAULT ? titleColor : '#ffffff',
                  textShadow: '0 1px 4px rgba(0,0,0,0.7)',
                }}
                className={cn(
                  'pointer-events-auto min-w-0 max-w-full rounded-md px-1 py-0.5 text-left leading-snug line-clamp-2 whitespace-pre-wrap transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
                  !title && 'opacity-60',
                )}
              >
                {title || '点击设置标题'}
              </button>
            )}
          </div>
        )}
        {video ? (
          <>
            {/* 模糊背景填充（Step C，letterboxFill='blur' 时）：同源视频镜像副本，
                object-cover 放大铺满 + 模糊，播放态由主视频事件驱动同步；
                静音常开、无控件、pointer-events-none，纯装饰层 */}
            {letterboxFill === 'blur' && (
              <video
                ref={bgVideoRef}
                src={src}
                aria-hidden
                tabIndex={-1}
                muted
                loop
                playsInline
                preload="auto"
                className="pointer-events-none absolute inset-0 z-0 h-full w-full scale-125 object-cover blur-2xl"
              />
            )}
            <video
              ref={(el) => {
                localVideoRef.current = el;
                setVideoRef(index, el);
              }}
              src={src}
              // 原生控件默认不挂载（录屏干净）；hover 才显示，专注模式播放中永不显示；
              // 顶栏「录屏」开启（lockControls）后专注模式下悬停也锁定
              controls={hovered && !lockControls && !(focusMode && selfPlaying)}
              playsInline
              preload="auto"
              loop={loop}
              muted={muted}
              onError={() => setVideoError(true)}
              onPlay={syncBgFromMain}
              onPause={syncBgFromMain}
              onSeeked={syncBgFromMain}
              onRateChange={syncBgFromMain}
              onLoadedMetadata={syncBgFromMain}
              className={cn(
                'relative z-10 h-full w-full',
                // cover = 铺满裁切（用户可选，无黑边）；base/blur 维持 contain 不裁切（蓝图 §13 原行为）
                letterboxFill === 'cover' ? 'object-cover' : 'object-contain',
              )}
              aria-label={`位置 ${index + 1} 的视频：${title || video.originalName}`}
            />
            {videoError && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-black/85 px-4 text-center">
                <p className="text-sm font-medium text-destructive">视频加载失败</p>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  文件可能已损坏或格式不受支持，可尝试替换或移除
                </p>
              </div>
            )}
          </>
        ) : htmlFile ? (
          htmlSuspended ? (
            <div className="absolute inset-0 bg-black" aria-hidden />
          ) : (
          <>
            {/* 沙箱渲染：仅 allow-scripts，绝不给 allow-same-origin（BLUEPRINT §11.3）；
                服务端对该 URL 还强制 CSP sandbox + nosniff + no-store 双保险。
                页面缩放（htmlScale）：iframe 以放大 1/scale 的虚拟视口渲染页面，
                再 transform scale 等比缩回卡片框 —— 页面内容整体缩小后完整可见，
                解决固定宽高的桌面页在小卡片内被裁切/滚动的问题；
                scale=1（默认）时 width/height 100% 与引入前行为完全一致。 */}
            <iframe
              ref={iframeRef}
              key={iframeNonce}
              src={iframeSrc}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              title={title || htmlFile.originalName}
              onLoad={() => setHtmlStatus('ready')}
              onError={() => setHtmlStatus('error')}
              className="absolute inset-0 border-0 bg-white"
              style={{
                width: `${100 / htmlScaleRatio}%`,
                height: `${100 / htmlScaleRatio}%`,
                transform: `scale(${htmlScaleRatio})`,
                transformOrigin: 'top left',
              }}
            />
            {/* 单卡暂停/继续：录屏时停在某一帧讲解；锁定控件时隐藏 */}
            {htmlStatus === 'ready' && (!lockControls || !focusMode) && (
              <button
                type="button"
                onClick={() => {
                  const win = iframeRef.current?.contentWindow;
                  if (!win) return;
                  win.postMessage(
                    {
                      __oc: 1,
                      token: htmlToken,
                      action: htmlPaused ? 'play' : 'pause',
                      at: htmlPaused ? Date.now() + 100 : undefined,
                    },
                    '*',
                  );
                }}
                title={htmlPaused ? '继续播放' : '暂停'}
                aria-label={htmlPaused ? '继续播放' : '暂停'}
                className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                {htmlPaused ? <Play className="h-4 w-4 fill-current" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
              </button>
            )}
            {/* 硬边界标注：GIF / `<img>` SVG 无法暂停，只承诺「重来」 */}
            {isHtml && htmlCaps && (htmlCaps.gif > 0 || htmlCaps.svgImage > 0) && (
              <span className="absolute bottom-2.5 right-2.5 z-10 rounded-md border border-amber-400/30 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-100 backdrop-blur-sm">
                仅重来
              </span>
            )}
            {htmlStatus === 'loading' && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-card">
                <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
                <p className="text-xs text-muted-foreground">页面加载中…</p>
              </div>
            )}
            {htmlStatus === 'error' && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-card px-4 text-center">
                <p className="text-sm font-medium text-destructive">页面加载失败</p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  文件可能缺失或内容无法渲染
                </p>
                <button
                  type="button"
                  onClick={retryHtml}
                  className="mt-1 inline-flex h-8 items-center rounded-lg border border-border bg-muted/60 px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  重试
                </button>
              </div>
            )}
            {/* 拖拽护盾：iframe 会吞掉拖拽事件，页面级拖入时在其上方铺一层可落放遮罩，
                保证「拖文件到 HTML 卡片」与视频卡片体验一致 */}
            {dragActive && (
              <div
                className="absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-primary/70 bg-primary/10"
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
              >
                <p className="rounded-full bg-background/90 px-3 py-1 text-xs font-medium text-primary shadow">
                  松开鼠标添加内容（不会覆盖本卡片）
                </p>
              </div>
            )}
          </>
          )
        ) : imageFile ? (
          <>
            {/* 模糊背景填充（Step C）：同图放大铺满 + 模糊，静态零成本 */}
            {letterboxFill === 'blur' && (
              <img
                src={src}
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 z-0 h-full w-full scale-125 object-cover blur-2xl"
              />
            )}
            {/* 图片渲染：base/blur 维持 contain 不裁切（蓝图 §13 铁律），cover 时铺满裁切；
                以 <img> 渲染 SVG，脚本天然不执行，服务端另有 CSP sandbox 兜底 */}
            <img
              src={src}
              alt={`位置 ${index + 1} 的图片：${title || imageFile.originalName}`}
              loading="lazy"
              onError={() => setImageError(true)}
              className={cn(
                'relative z-10 h-full w-full',
                letterboxFill === 'cover' ? 'object-cover' : 'object-contain',
              )}
            />
            {imageError && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-black/85 px-4 text-center">
                <p className="text-sm font-medium text-destructive">图片加载失败</p>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  文件可能已损坏或格式不受支持，可尝试替换或移除
                </p>
              </div>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 px-3 text-muted-foreground/70 transition-colors hover:bg-accent hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed"
            aria-label={`位置 ${index + 1}：暂无内容，点击上传`}
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-muted-foreground/40">
              <UploadCloud className="h-5 w-5" aria-hidden />
            </span>
            <span className="text-sm font-medium">暂无内容</span>
            <span className="text-[11px] text-muted-foreground/60">点击选择或拖入视频 / 图片 / HTML 文件</span>
          </button>
        )}

        {/* HTML / 图片类型角标（内容区左上，位置角标右侧；编号隐藏时直接落在左上角） */}
        {isHtml && !overlayMode && showInfo && (
          <span className={cn(
            'absolute left-2.5 top-2.5 z-10 flex items-center gap-1 rounded-md border border-white/10 bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-300 backdrop-blur-sm',
            showIndex && 'ml-9',
          )}>
            <Code2 className="h-3 w-3" aria-hidden />
            {isBundle ? 'HTML 包' : 'HTML'}
          </span>
        )}
        {isImage && !overlayMode && showInfo && (
          <span className={cn(
            'absolute left-2.5 top-2.5 z-10 flex items-center gap-1 rounded-md border border-white/10 bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-300 backdrop-blur-sm',
            showIndex && 'ml-9',
          )}>
            <ImageIcon className="h-3 w-3" aria-hidden />
            图片
          </span>
        )}

        {/* 录制舞台模型标签：只在录制态传入，普通工作台不显示 */}
        {recordLabel && (
          <span className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 max-w-[75%] truncate rounded-md border border-white/10 bg-black/65 px-2 py-1 text-[11px] font-semibold text-white/95 backdrop-blur-sm">
            {recordLabel}
          </span>
        )}

        {/* 上传中遮罩 */}
        {uploading && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 bg-black/70 backdrop-blur-sm">
            <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden />
            <p className="text-xs tabular-nums text-zinc-100">
              {typeof uploadPercent === 'number' && uploadPercent > 0
                ? `正在上传 ${uploadPercent}%`
                : '正在上传…'}
            </p>
            {typeof uploadPercent === 'number' && uploadPercent > 0 && (
              <div className="h-1 w-24 overflow-hidden rounded-full bg-white/20" aria-hidden>
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-200"
                  style={{ width: `${uploadPercent}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 标题 / 属性信息区（两者可独立显隐）：below 标题在此渲染；
          above 在内容上方独立标题带；overlay 排他显示在内容顶部（三种位置互斥） */}
      {(belowMode || showInfo) && (
      <div className="flex flex-1 flex-col gap-1.5 p-2.5 sm:p-3">
        {belowMode && titleTextarea}
        {showInfo && (video || htmlFile || imageFile) && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            {/* 状态点：HTML 显示加载状态（绿=就绪 / 琥珀=加载中 / 红=失败）；视频与图片默认就绪 */}
            <span className="flex min-w-0 items-center gap-1.5">
              {isHtml && (
                <span
                  role="status"
                  aria-label={
                    htmlStatus === 'ready' ? '页面就绪' : htmlStatus === 'loading' ? '页面加载中' : '页面加载失败'
                  }
                  className={cn(
                    'h-1.5 w-1.5 shrink-0 rounded-full',
                    htmlStatus === 'ready' && 'bg-emerald-500',
                    htmlStatus === 'loading' && 'animate-pulse bg-amber-500',
                    htmlStatus === 'error' && 'bg-destructive',
                  )}
                />
              )}
              <span className="min-w-0 truncate" title={displayName}>
                {displayName} · {formatBytes(displaySize)}
              </span>
              {/* 评测摘要：模型名与评分只在填过之后出现，未评测的卡片保持原样 */}
              {slot.eval?.model && (
                <span
                  className="hidden max-w-[7.5rem] shrink-0 truncate rounded border border-border/70 px-1 text-[10px] font-medium text-foreground/70 sm:inline"
                  title={`模型：${slot.eval.model}`}
                >
                  {slot.eval.model}
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-0.5">
              {/* 人工评测：星级 + 入口；评分只在有值时着色，避免喧宾夺主 */}
              {onOpenEval && (
                <button
                  type="button"
                  onClick={() => onOpenEval(index)}
                  title={slot.eval?.rating ? `评分 ${slot.eval.rating}/5 · 编辑评测` : '记录评测与评分'}
                  aria-label={`位置 ${index + 1} 的评测${slot.eval?.rating ? `：${slot.eval.rating} 星` : ''}`}
                  className={cn(
                    'inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                    slot.eval?.rating
                      ? 'text-amber-500 hover:bg-amber-500/10'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <Star
                    className={cn('h-3.5 w-3.5', slot.eval?.rating && 'fill-amber-400 text-amber-400')}
                    aria-hidden
                  />
                  {slot.eval?.rating ? slot.eval.rating : ''}
                </button>
              )}
              {/* 单卡比例覆盖（蓝图 §13）：跟随全局或指定框型；null = 恢复跟随 */}
              {onAspectOverride && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title="本卡比例（覆盖全局）"
                      aria-label={`位置 ${index + 1} 的比例：${slot.aspectRatio ? aspectLabel(slot.aspectRatio) : '跟随全局'}`}
                      className={cn(
                        'rounded-md px-1.5 py-1 text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                        slot.aspectRatio
                          ? 'text-primary hover:bg-primary/10'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {slot.aspectRatio ? aspectLabel(slot.aspectRatio) : '跟随'}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[8.5rem] border-border bg-card">
                    {([null, '16:9', '9:16', '1:1', 'original', 'custom'] as const).map((a) => (
                      <DropdownMenuItem
                        key={a ?? 'follow'}
                        onClick={() => onAspectOverride(index, a)}
                        className={cn(
                          'text-[13px]',
                          (slot.aspectRatio ?? null) === a && 'font-semibold text-primary',
                        )}
                      >
                        {a === null ? '跟随全局' : aspectLabel(a)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                title={isHtml ? '替换 HTML 页面' : isImage ? '替换图片' : '替换视频'}
                aria-label={`替换位置 ${index + 1} 的内容`}
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => onClear(index)}
                disabled={uploading}
                title={isHtml ? '移除 HTML 页面' : isImage ? '移除图片' : '移除视频'}
                aria-label={`移除位置 ${index + 1} 的内容`}
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/50 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          </div>
        )}
      </div>
      )}

      {/* 隐藏的文件选择框（按当前卡片状态收窄类型） */}
      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFiles([file], index);
          e.target.value = '';
        }}
      />

      {/* 隐藏的图标选择框（above 标题带头像，仅图片类型；服务端另有 5MB 上限与扩展名白名单） */}
      <input
        ref={iconInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/bmp,image/avif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onIconFiles?.(file, index);
          e.target.value = '';
        }}
      />
    </article>
  );
});
