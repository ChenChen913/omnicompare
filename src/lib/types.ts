/**
 * 前后端共享的常量、类型与纯工具函数（不含任何 Node API，可安全用于客户端）
 */
import type { IconMode } from './model-icon-rules';
import type { EditConfig } from './video-edit/types';

/** 视频数量下限 / 上限 */
export const SLOT_MIN = 1;
export const SLOT_MAX = 12;

/** 单个视频文件大小上限（200MB） */
export const MAX_FILE_SIZE = 200 * 1024 * 1024;

/** 允许的视频扩展名 */
export const VIDEO_EXTS = ['.mp4', '.m4v', '.mov', '.webm', '.ogv', '.avi', '.mkv'] as const;

/** 单个 HTML 文件大小上限（10MB，见 BLUEPRINT §8） */
export const MAX_HTML_SIZE = 10 * 1024 * 1024;

/** 允许的 HTML 扩展名 */
export const HTML_EXTS = ['.html', '.htm'] as const;

/** 单个图片文件大小上限（20MB，第二阶段 Step A） */
export const MAX_IMAGE_SIZE = 20 * 1024 * 1024;

/** 允许的图片扩展名（SVG 以 <img> 渲染 + 服务端 CSP 沙箱双保险，脚本不执行） */
export const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif'] as const;

/** zip 资源包大小上限（50MB，第二阶段 Step B：多文件 HTML 页面） */
export const MAX_BUNDLE_SIZE = 50 * 1024 * 1024;

/** zip 包解压后总大小上限（120MB，防 zip 炸弹） */
export const MAX_BUNDLE_UNCOMPRESSED = 120 * 1024 * 1024;

/** zip 包内文件数上限 */
export const MAX_BUNDLE_FILES = 300;

/** zip 包入口文件（必须存在于包根目录） */
export const BUNDLE_ENTRY = 'index.html';

/** zip 包内允许的资源扩展名（web 资产白名单，其余一律拒收） */
export const BUNDLE_ASSET_EXTS = [
  '.html', '.htm', '.css', '.js', '.mjs', '.json', '.txt',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.wav', '.ogg', '.mp4', '.webm',
  '.wasm',
] as const;

/** 背景音乐文件大小上限（50MB） */
export const MAX_AUDIO_SIZE = 50 * 1024 * 1024;

/** 卡片图标（above 标题带头像/图标）大小上限：仅在标题带内 44px 展示，5MB 绰绰有余 */
export const MAX_ICON_SIZE = 5 * 1024 * 1024;

/** 允许的背景音乐扩展名（均为浏览器原生可解码格式） */
export const AUDIO_EXTS = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga', '.flac'] as const;

/** 判断是否为可接受的背景音乐文件（扩展名或 MIME 判别） */
export function isAudioFile(name: string, mimeType?: string): boolean {
  if (mimeType && mimeType.startsWith('audio/')) return true;
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  if (!m) return false;
  return (AUDIO_EXTS as readonly string[]).includes(`.${m[1].toLowerCase()}`);
}

/** 标题最大长度 */
export const TITLE_MAX = 100;

/** 提示词文本上限（录屏入镜用的提示词框，textarea 输入与 API 校验共用） */
export const PROMPT_MAX = 2000;

/** 署名文本上限（测评博主 / 账号 / tag 一行） */
export const BYLINE_MAX = 200;

/** 水印文字上限（防伪水印短语） */
export const WATERMARK_MAX = 60;

/** 水印字体形式选项：default = 系统默认，serif = 衬线，hand = 手写，mono = 等宽 */
export type WatermarkFamily = 'default' | 'serif' | 'hand' | 'mono';
export const WATERMARK_FAMILIES: readonly WatermarkFamily[] = ['default', 'serif', 'hand', 'mono'];

/** 水印颜色深浅：auto = 跟随主题前景色，white = 白（深色画面醒目），black = 黑（浅色画面醒目） */
export type WatermarkColor = 'auto' | 'white' | 'black';
export const WATERMARK_COLORS: readonly WatermarkColor[] = ['auto', 'white', 'black'];

/** 水印巡游速度：slow = 慢（45s 一大圈），normal = 标准（30s），fast = 快（15s） */
export type WatermarkSpeed = 'slow' | 'normal' | 'fast';
export const WATERMARK_SPEEDS: readonly WatermarkSpeed[] = ['slow', 'normal', 'fast'];
/** 巡游一圈的秒数：动画 keyframes 固定，仅切 duration；UI 标签「慢 / 标准 / 快」 */
export const WATERMARK_SPEED_SECONDS: Record<WatermarkSpeed, number> = { slow: 45, normal: 30, fast: 15 };

/** 水印字号范围（px）：最小可辨、最大不独占屏幕 */
export const WATERMARK_FONT_MIN = 24;
export const WATERMARK_FONT_MAX = 160;

/** 水印不透明度范围（%）：太实挡内容、太虚失去防伪意义 */
export const WATERMARK_OPACITY_MIN = 5;
export const WATERMARK_OPACITY_MAX = 80;

/** 标题对齐方向（全局同步，存项目 settings） */
export type TitleAlign = 'left' | 'center' | 'right';

/** 合法的标题对齐取值（API 校验与前端选项的共同来源） */
export const TITLE_ALIGNS = ['left', 'center', 'right'] as const;

/** 标题字号范围（px）：全局同步调节的上下限与默认值（上限 96：above 高级标题带 + 大屏/远看场景需要更大字号） */
export const TITLE_FONT_MIN = 12;
export const TITLE_FONT_MAX = 96;
export const TITLE_FONT_DEFAULT = 16;

/** 字号快捷档位（含默认与上限）：供菜单一键跳档，覆盖小→特大全区间 */
export const TITLE_FONT_PRESETS = [16, 24, 32, 40, 48, 64, 80, TITLE_FONT_MAX] as const;

/** 标题位置：below = 内容下方（v1 行为，可编辑 textarea）；above = 内容上方独立标题带（不遮内容）；
 *  overlay = 内容内部顶部叠加（三者排他） */
export type TitlePosition = 'below' | 'above' | 'overlay';

/** 合法的标题位置取值 */
export const TITLE_POSITIONS = ['below', 'above', 'overlay'] as const;

/** 标题字重：CSS font-weight 数值（100-900，步进 100），自由调节不再限三档 */
export type TitleWeight = number;

export const TITLE_WEIGHT_MIN = 100;
export const TITLE_WEIGHT_MAX = 900;
export const TITLE_WEIGHT_STEP = 100;
export const TITLE_WEIGHT_DEFAULT = 400;

/** 旧枚举字重 → 数值迁移映射（存量清单读到旧值时归一化为对应数值） */
export const TITLE_WEIGHT_LEGACY: Readonly<Record<string, number>> = {
  normal: 400,
  medium: 500,
  bold: 700,
};

/** 字重快捷档（含默认与两极）：滑杆之外的一键跳档 */
export const TITLE_WEIGHT_PRESETS = [300, 400, 500, 700, 900] as const;

/** 标题颜色哨兵值：跟随主题（below 用前景色；overlay 用白色+投影保可读） */
export const TITLE_COLOR_DEFAULT = 'default';

/** 标题颜色色板（白名单，防任意 CSS 注入）：覆盖深/浅背景与叠加场景常用色 */
export const TITLE_COLOR_PALETTE = [
  '#ffffff', '#000000', '#facc15', '#f87171', '#fb923c',
  '#4ade80', '#22d3ee', '#a78bfa', '#f472b6',
] as const;

/**
 * 校验标题颜色：'default' 或色板内 hex；其余一律 null（调用方回落默认）。
 * 色板白名单保证落库/渲染的都是受控值，不引入任意 CSS。
 */
export function parseTitleColor(raw: unknown): string | null {
  if (raw === TITLE_COLOR_DEFAULT) return TITLE_COLOR_DEFAULT;
  if (typeof raw === 'string' && (TITLE_COLOR_PALETTE as readonly string[]).includes(raw)) {
    return raw;
  }
  return null;
}

/** 内容类型：video / html（MVP）+ image（第二阶段 Step A，SVG 随图片链路支持） */
export type ContentKind = 'video' | 'html' | 'image';

/** 内容比例：original = 16:9 容器 + contain（v1 行为） */
export type AspectRatio = '16:9' | '9:16' | '1:1' | 'original' | 'custom';

/** 合法的比例取值（API 校验与前端选项的共同来源，避免各路由各写一份） */
export const ASPECT_RATIOS = ['16:9', '9:16', '1:1', 'original', 'custom'] as const;

/** 合法的播放倍速取值 */
export const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2] as const;

/** 自定义比例的宽高上限（防 NaN/Infinity/荒谬值进入 CSS aspect-ratio） */
export const CUSTOM_RATIO_MAX = 10000;

/** 留白填充模式：base = 底色吸收（黑边）；blur = 同内容模糊放大铺底；cover = 铺满裁切（object-cover，无黑边） */
export type LetterboxFill = 'base' | 'blur' | 'cover';

/** 合法的留白填充取值（API 校验与前端选项的共同来源） */
export const LETTERBOX_FILLS = ['base', 'blur', 'cover'] as const;

/**
 * 缩放档位（百分比）：整墙缩放（wallScale）与网页页面缩放（htmlScale）共用同一套档位。
 * 100 = 原始大小（默认，行为与引入前完全一致）；档位为固定白名单，不开放任意数值。
 */
export const SCALE_STEPS = [100, 75, 66, 50, 33] as const;

/**
 * 校验缩放档位：仅接受 SCALE_STEPS 白名单内的数值，其余返回 null（调用方回落默认/驳回）。
 * 前后端共用同一判据，避免各路由各写一份导致标准漂移。
 */
export function parseScaleOption(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return (SCALE_STEPS as readonly number[]).includes(n) ? n : null;
}

/** 文件元数据（v1 SlotVideo 的沿用） */
export interface FileMeta {
  /** 服务器上生成的唯一文件名（uuid + 扩展名） */
  filename: string;
  /** 用户上传时的原始文件名 */
  originalName: string;
  /** 文件字节数 */
  size: number;
  /** MIME 类型 */
  mimeType: string;
}

/** 兼容别名：v1 代码中的 SlotVideo 即 FileMeta */
export type SlotVideo = FileMeta;

export interface Slot {
  /** 位置序号 0-based */
  index: number;
  /** 用户自定义标题 / 介绍 */
  title: string;
  /** 已放置的视频文件；空位或 HTML 条目为 null */
  video: SlotVideo | null;
  /** 条目类型（Step 5 扩展字段，向后兼容）：缺省视为 video；旧客户端只需忽略 */
  kind?: ContentKind;
  /** 已放置的 HTML 文件；仅 kind='html' 时存在 */
  html?: FileMeta | null;
  /** HTML 是否为 zip 资源包（Step B）；仅 kind='html' 时存在 */
  bundle?: boolean;
  /** 已放置的图片文件；仅 kind='image' 时存在（第二阶段 Step A） */
  image?: FileMeta | null;
  /** 卡片图标/头像（above 标题带内展示，44px 圆形）：null/缺省 = 未设置；
   *  undefined = 视图未携带（旧客户端，写路径保留原值）；仅由 /api/videos/icon 路由变更 */
  icon?: FileMeta | null;
  /** 图标管理模式（v2 扩展字段，向后兼容）：auto = 系统按标题自动维护（标题换模型时跟着换）；
   *  manual = 用户手动上传；off = 用户手动移除后不再自动填；undefined = 老数据/未管理 */
  iconMode?: IconMode;
  /** 自动图标对应的模型 id（即 public/model-icons/[id].png 的文件名），仅 iconMode='auto' 时有值 */
  iconPreset?: string;
  /** 单卡比例覆盖（Step 7 扩展字段，向后兼容）：null/缺省 = 跟随全局（蓝图 §13） */
  aspectRatio?: AspectRatio | null;
  /** 人工评测信息（schema v2 扩展）：undefined = 视图未携带（写路径保留原值）；
   *  null = 清除；对象 = 整体写入（仅由评测接口/写清单路径变更） */
  eval?: ItemEval | null;
}

/** 排列矩阵：rows 行 × cols 列（rows*cols >= 视频数量，多出的为留空格） */
export interface Layout {
  rows: number;
  cols: number;
}

export interface Manifest {
  /** 视频位置个数 */
  count: number;
  /** 当前排列矩阵（layoutMode='auto' 时为按 count 自动计算的近方形矩阵） */
  layout: Layout;
  slots: Slot[];
  /** 布局模式（Step 6 扩展字段，向后兼容：缺省视为 manual）。
   * auto = 用户交给系统按数量自动排矩阵；manual = 用户显式选择了行列 */
  layoutMode?: 'auto' | 'manual';
  /** 项目级播放与展示设置（Step 7 扩展字段，向后兼容：缺省视为 defaultSettings()） */
  settings?: ManifestSettings;
}

/** v1 视图的项目级设置（Blueprint §7 ProjectSettings 的 v1 平铺子集） */
export interface ManifestSettings {
  aspectRatio: AspectRatio;
  /** 自定义比例宽高：aspectRatio='custom' 时生效；缺省/非法 = 回落 16:9 */
  customRatio?: { w: number; h: number };
  showTitles: boolean;
  showInfo: boolean;
  /** 位置编号显隐（全局同步）：缺省/非法回落 true（v1 行为，编号常显） */
  showIndex?: boolean;
  loop: boolean;
  muted: boolean;
  playbackRate: number;
  /** 留白填充（第二阶段 Step C）：base = 底色吸收；blur = 模糊背景填充；cover = 铺满裁切（仅视频/图片，HTML 豁免） */
  letterboxFill: LetterboxFill;
  /** 整墙缩放百分比（全局同步）：缺省/非法回落 100（v1 行为） */
  wallScale?: number;
  /** 网页页面缩放百分比（全局同步，仅 HTML 卡片生效）：缺省/非法回落 100（v1 行为） */
  htmlScale?: number;
  /** 自动适配视口（全局同步）：整墙高度超出视口可用空间时自动等比缩小到恰好同屏（截图/录屏全入镜）；
   *  专注模式恒定生效，不依赖此开关。缺省/非法回落 true（默认开启） */
  autoFit?: boolean;
  /** 标题对齐（全局同步）：缺省/非法回落 center */
  titleAlign?: TitleAlign;
  /** 标题字号 px（全局同步）：缺省/非法回落 TITLE_FONT_DEFAULT */
  titleFontSize?: number;
  /** 标题位置（全局同步）：缺省/非法回落 below（v1 行为） */
  titlePosition?: TitlePosition;
  /** 标题字重（全局同步）：CSS font-weight 数值；缺省/非法回落 400（旧枚举字符串自动迁移） */
  titleWeight?: TitleWeight;
  /** 标题颜色（全局同步）：'default' 或色板 hex；缺省/非法回落 'default' */
  titleColor?: string;
  /** 背景音乐文件（全局唯一一轨）：缺省 = 未设置；文件本体存项目 files/，经 /api/files 服务 */
  bgm?: FileMeta | null;
  /** 背景音乐音量（0-100）：缺省/非法回落 100 */
  bgmVolume?: number;
  /** 提示词文本（矩阵下方提示词框内容，录屏入镜用）：缺省 = 空 */
  promptText?: string;
  /** 提示词框显隐：缺省/非法回落 false（隐藏） */
  showPrompt?: boolean;
  /** 署名文本（测评博主 / 账号 / tag）：缺省 = 空 */
  bylineText?: string;
  /** 署名行显隐：缺省/非法回落 false（隐藏） */
  showByline?: boolean;
  /** 水印显隐（防伪标志，浮动漂移在视频上方）：缺省/非法回落 false（隐藏） */
  showWatermark?: boolean;
  /** 水印文字：缺省 = 空 */
  watermarkText?: string;
  /** 水印字号（px，24-160）：缺省/非法回落 48 */
  watermarkFontSize?: number;
  /** 水印字体形式（default/serif/hand/mono）：缺省/非法回落 default */
  watermarkFontFamily?: WatermarkFamily;
  /** 水印颜色深浅（auto/white/black）：缺省/非法回落 auto */
  watermarkColor?: WatermarkColor;
  /** 水印巡游速度（slow/normal/fast）：缺省/非法回落 normal */
  watermarkSpeed?: WatermarkSpeed;
  /** 锁定视频控件（录屏模式）：true 时专注模式下悬停不再显示进度条/播放键 */
  lockControls?: boolean;
  /** 水印字重（normal/bold）：缺省/非法回落 bold */
  watermarkFontWeight?: 'normal' | 'bold';
  /** 水印不透明度（%，5-80）：缺省/非法回落 30 */
  watermarkOpacity?: number;
}

/**
 * 校验并规范化自定义比例：非法（缺失、非对象、NaN/Infinity、越界）一律返回 null。
 * 前后端、v1/v2 路由共用同一套判据，避免各处各写一份导致标准漂移。
 */
export function parseCustomRatio(raw: unknown): { w: number; h: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const w = Number(c.w);
  const h = Number(c.h);
  if (!Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (w <= 0 || h <= 0 || w > CUSTOM_RATIO_MAX || h > CUSTOM_RATIO_MAX) return null;
  return { w, h };
}

/**
 * 比例选项 -> CSS aspect-ratio 值。
 * original = 16/9 容器 + contain（蓝图 §13）；custom 需要传入自定义宽高，
 * 缺失或非法时回落 16/9，保证任何情况下都能得到一个合法容器。
 */
export function aspectCss(
  a: AspectRatio | null | undefined,
  custom?: { w: number; h: number },
): string {
  switch (a) {
    case '9:16':
      return '9 / 16';
    case '1:1':
      return '1 / 1';
    case 'custom':
      return custom && custom.w > 0 && custom.h > 0 ? `${custom.w} / ${custom.h}` : '16 / 9';
    case '16:9':
    case 'original':
    default:
      return '16 / 9';
  }
}

/** 比例选项的界面标签；null = 跟随全局 */
export function aspectLabel(a: AspectRatio | null | undefined): string {
  switch (a) {
    case '16:9':
      return '16:9';
    case '9:16':
      return '9:16';
    case '1:1':
      return '1:1';
    case 'custom':
      return '自定义';
    case null:
      return '跟随';
    case 'original':
    default:
      return '原始';
  }
}

/* ============================== schema v2 ============================== */

/**
 * 人工评测信息（全部可选；缺省 = 未评测，与旧数据完全兼容）。
 * 校验/归一化规则见 src/lib/eval.ts —— 磁盘数据与写接口共用同一份判据。
 */
export interface ItemEval {
  /** 生成该内容使用的提示词 */
  prompt?: string;
  /** 模型名称（展示用，如 GPT-5 / Claude / Gemini） */
  model?: string;
  /** 模型版本/快照（可选） */
  modelVersion?: string;
  /** 生成时间（ISO 8601） */
  generatedAt?: string;
  /** 生成耗时（毫秒） */
  durationMs?: number;
  /** 生成成本（美元，可选；仅用于人工记录，不做汇率换算） */
  costUSD?: number;
  /** 人工评分 1-5 */
  rating?: number;
  /** 优点 */
  pros?: string;
  /** 缺点 */
  cons?: string;
  /** 评测备注 */
  notes?: string;
  /** 标签（≤8 个） */
  tags?: string[];
}

/** 内容条目基础字段（id 为全生命周期稳定锚点，order 决定矩阵位置，0..n-1 紧凑无空洞） */
export interface ContentItemBase {
  id: string;
  kind: ContentKind;
  title: string;
  order: number;
  /** null = 跟随全局比例 */
  aspectRatio: AspectRatio | null;
  /** 人工评测信息：缺省 = 未评测（旧项目数据无此字段） */
  eval?: ItemEval;
  /** 卡片图标/头像（above 标题带）：缺省 = 未设置；仅由 /api/videos/icon 路由变更 */
  icon?: FileMeta | null;
  /** 图标管理模式（auto/manual/off）：缺省 = 老数据或未管理；见 model-icon-rules.ts */
  iconMode?: IconMode;
  /** 自动图标对应的模型 id（= public/model-icons 文件名） */
  iconPreset?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VideoAsset {
  kind: 'video';
  file: FileMeta;
}

export interface HtmlAsset {
  kind: 'html';
  file: FileMeta;
  /** 加载状态：服务端落库即 ready，客户端渲染时按 iframe 事件本地流转 */
  status: 'loading' | 'ready' | 'error';
  /** zip 资源包条目（第二阶段 Step B）：file.filename 同时是 files/ 下的目录名，
   * 页面经 /api/bundles/[filename]/index.html 服务；缺省 = 单文件 HTML */
  bundle?: boolean;
}

export interface ImageAsset {
  kind: 'image';
  file: FileMeta;
}

export type ContentItem = ContentItemBase & (VideoAsset | HtmlAsset | ImageAsset);

/** 项目级播放与展示设置 */
export interface ProjectSettings {
  aspectRatio: AspectRatio;
  customRatio?: { w: number; h: number };
  /** 标题显隐：控制内容下方标题输入框 */
  showTitles: boolean;
  /** 属性信息显隐：控制标题下方信息行（文件名/大小/比例/操作） */
  showInfo: boolean;
  /** 位置编号显隐：控制卡片左上角数字角标（兼作拖拽手柄，隐藏后仅视觉消失、拖拽能力保留） */
  showIndex: boolean;
  loop: boolean;
  muted: boolean;
  playbackRate: number;
  /** 留白填充（第二阶段 Step C）：base = 底色吸收（默认）；blur = 同内容模糊放大铺底；cover = 铺满裁切 */
  letterboxFill: LetterboxFill;
  /** 整墙缩放百分比（全局同步，SCALE_STEPS 档位）：100 = 原始大小；小档位让纵向多行布局整墙同屏，便于截图 */
  wallScale: number;
  /** 网页页面缩放百分比（全局同步，仅 HTML 卡片生效）：iframe 以放大视口渲染再等比缩回，页面内容完整可见 */
  htmlScale: number;
  /** 自动适配视口（全局同步）：开启时整墙高度超出视口可用空间即自动等比缩小到恰好同屏，
   *  优先于 wallScale 手动档；关闭时回到 wallScale 档位行为。专注模式恒定自动适配 */
  autoFit: boolean;
  /** 标题对齐（全局同步）：left / center / right */
  titleAlign: TitleAlign;
  /** 标题字号 px（全局同步，TITLE_FONT_MIN~MAX） */
  titleFontSize: number;
  /** 标题位置（全局同步）：below = 内容下方；above = 内容上方独立标题带；overlay = 内容内部顶部叠加（三者排他） */
  titlePosition: TitlePosition;
  /** 标题字重（全局同步）：CSS font-weight 数值 100-900（步进 100；旧枚举 normal/medium/bold 读路径自动迁移为 400/500/700） */
  titleWeight: TitleWeight;
  /** 标题颜色（全局同步）：'default' 或色板 hex */
  titleColor: string;
  /** 背景音乐文件（全局唯一一轨）：null = 未设置；文件本体存项目 files/，经 /api/files 服务。
   *  仅由 /api/videos/bgm 路由写入（文件与清单同临界区变更），settings PATCH 不受理 */
  bgm: FileMeta | null;
  /** 背景音乐音量（0-100） */
  bgmVolume: number;
  /** 提示词文本（矩阵下方提示词框内容，录屏入镜用） */
  promptText: string;
  /** 提示词框显隐（录屏时开启，录完可关） */
  showPrompt: boolean;
  /** 署名文本（测评博主 / 账号 / tag） */
  bylineText: string;
  /** 署名行显隐 */
  showByline: boolean;
  /** 水印显隐（防伪标志，浮动漂移在视频上方） */
  showWatermark: boolean;
  /** 水印文字 */
  watermarkText: string;
  /** 水印字号（px，24-160） */
  watermarkFontSize: number;
  /** 水印字体形式（default/serif/hand/mono） */
  watermarkFontFamily: WatermarkFamily;
  /** 水印颜色深浅（auto/white/black） */
  watermarkColor: WatermarkColor;
  /** 水印巡游速度（slow/normal/fast） */
  watermarkSpeed: WatermarkSpeed;
  /** 锁定视频控件（录屏模式） */
  lockControls: boolean;
  /** 水印字重（normal/bold） */
  watermarkFontWeight: 'normal' | 'bold';
  /** 水印不透明度（%，5-80） */
  watermarkOpacity: number;
}

/** 项目（schema v2 顶层）：items 顺序即矩阵填充顺序 */
export interface Project {
  id: string;
  name: string;
  status: 'active' | 'draft' | 'archived';
  items: ContentItem[];
  layout: Layout | 'auto';
  /** 可见窗格数（v1 count 的沿用，1-12）；新 UI 全面接管后评估移除 */
  slotCount: number;
  settings: ProjectSettings;
  /** 视频剪辑工作台配置（可选扩展；旧项目无此字段 = 未配置） */
  edit?: EditConfig;
  createdAt: string;
  updatedAt: string;
}

/** 默认项目 id：v1 数据迁移的目标项目，API 兼容层的操作对象 */
export const DEFAULT_PROJECT_ID = 'default';

/**
 * 项目摘要（GET /api/projects 列表项）：
 * 只携带列表与切换 UI 需要的字段（名称 / 状态 / 更新时间 / 内容构成计数），
 * 不含 items 明细与 settings——避免每个项目全量读盘与归一化的读放大，
 * 响应体也不再随条目数线性膨胀。
 */
export interface ProjectSummary {
  id: string;
  name: string;
  status: Project['status'];
  createdAt: string;
  updatedAt: string;
  /** 内容条目总数（= items.length，非 slotCount） */
  itemCount: number;
  /** 视频条目数（顶栏自动适配：>0 显示播放组） */
  videoCount: number;
  /** 网页条目数（纯网页项目顶栏出「刷新全部」） */
  htmlCount: number;
  /** 图片条目数 */
  imageCount: number;
  /** 清单损坏标记：仅列表接口在读取失败时给出（数据保持原样，点开详情会返回 500） */
  broken?: boolean;
}

/** 从完整项目提取列表摘要（纯函数） */
export function toProjectSummary(p: Project): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    status: p.status,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    itemCount: p.items.length,
    videoCount: p.items.filter((it) => it.kind === 'video').length,
    htmlCount: p.items.filter((it) => it.kind === 'html').length,
    imageCount: p.items.filter((it) => it.kind === 'image').length,
  };
}

export function defaultSettings(): ProjectSettings {
  return {
    aspectRatio: 'original',
    showTitles: true,
    showInfo: true,
    // 位置编号默认显示（v1 行为不变）：截图/录屏场景可在「标题」菜单一键隐藏
    showIndex: true,
    loop: false,
    muted: true,
    playbackRate: 1,
    letterboxFill: 'base',
    // 缩放默认 100%：与引入前行为完全一致（wallScale 管整墙大小，htmlScale 管网页内部视口）；
    // autoFit 默认开启：整墙超出视口自动缩小同屏（纵向布局截图痛点），未超出时视觉零变化
    wallScale: 100,
    htmlScale: 100,
    autoFit: true,
    // 标题默认居中 + 16px：比正文更醒目（v1 行为 13px 偏小，用户反馈字体过小且未居中）
    titleAlign: 'center',
    titleFontSize: TITLE_FONT_DEFAULT,
    // 标题位置默认下方（v1 行为不变）；字重默认 400（常规）；颜色默认跟随主题常规样式
    titlePosition: 'below',
    titleWeight: TITLE_WEIGHT_DEFAULT,
    titleColor: TITLE_COLOR_DEFAULT,
    // 背景音乐默认未设置；音量默认 100%（配合全局静音可做"只留 BGM"的录屏预设）
    bgm: null,
    bgmVolume: 100,
    // 提示词与署名默认空文本 + 隐藏：录屏前在「标题」菜单按需开启
    promptText: '',
    showPrompt: false,
    bylineText: '',
    showByline: false,
    // 水印默认关闭：48px 加粗 30% 不透明度是防伪可辨又不喧宾夺主的起点
    showWatermark: false,
    watermarkText: '',
    watermarkFontSize: 48,
    watermarkFontFamily: 'default',
    watermarkColor: 'auto',
    watermarkSpeed: 'normal',
    lockControls: false,
    watermarkFontWeight: 'bold',
    watermarkOpacity: 30,
  };
}

/**
 * 校验并规范化标题字号：非有限数/越界一律返回 null（调用方回落默认值）。
 * 前后端共用同一判据，避免各路由各写一份导致标准漂移。
 */
export function parseTitleFontSize(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (n < TITLE_FONT_MIN || n > TITLE_FONT_MAX) return null;
  return n;
}

function isPrime(n: number): boolean {
  if (n < 2) return false;
  for (let i = 2; i * i <= n; i++) {
    if (n % i === 0) return false;
  }
  return true;
}

/**
 * 为给定视频个数生成可选的排列矩阵（行×列）。
 * - 优先给出能整除的矩阵（rows*cols === count），按“接近方形、横屏优先”排序；
 * - 质数（5、7、11 等只有长条可选时）补充“近方形 + 末尾留空”的矩阵。
 */
export function layoutOptionsFor(count: number): Layout[] {
  const exact: Layout[] = [];
  for (let r = 1; r <= count; r++) {
    if (count % r === 0) exact.push({ rows: r, cols: count / r });
  }
  exact.sort((a, b) => {
    const da = Math.abs(a.cols - a.rows);
    const db = Math.abs(b.cols - b.rows);
    if (da !== db) return da - db;
    const pa = a.cols >= a.rows ? 0 : 1;
    const pb = b.cols >= b.rows ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return a.rows - b.rows;
  });

  const options: Layout[] = [];
  if (count > 3 && isPrime(count)) {
    let best: Layout | null = null;
    for (let r = 2; r <= Math.ceil(Math.sqrt(count)) + 1; r++) {
      const c = Math.ceil(count / r);
      const area = r * c;
      if (
        !best ||
        area < best.rows * best.cols ||
        (area === best.rows * best.cols && Math.abs(c - r) < Math.abs(best.cols - best.rows))
      ) {
        best = { rows: r, cols: c };
      }
    }
    if (best) {
      options.push(best);
      if (best.rows !== best.cols) options.push({ rows: best.cols, cols: best.rows });
    }
  }
  options.push(...exact);

  const seen = new Set<string>();
  return options.filter((l) => {
    const key = `${l.rows}x${l.cols}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 给定数量的默认矩阵：第一个（最接近方形、横屏优先）选项 */
export function defaultLayoutFor(count: number): Layout {
  return layoutOptionsFor(count)[0] ?? { rows: 1, cols: count };
}

/**
 * Auto Layout（蓝图 §12）：按 count 自动求近方形矩阵。
 * cols = ceil(sqrt(count))，rows = ceil(count / cols)，保证 rows*cols >= count。
 * 窄屏（<768px）下的列数收窄到 2 由渲染层处理，此函数始终返回桌面端矩阵。
 */
export function autoLayoutFor(count: number): Layout {
  const n = Math.max(1, Math.floor(count));
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.max(1, Math.ceil(n / cols));
  return { rows, cols };
}

/** 扩展名 -> MIME 类型（含视频/图片/web 资产；web 资产类型供 zip 包条目静态服务使用） */
export function mimeFromExt(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  const ext = m ? `.${m[1].toLowerCase()}` : '';
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/x-m4v',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.ogv': 'video/ogg',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.bmp': 'image/bmp',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.html': 'text/html',
    '.htm': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.txt': 'text/plain',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.oga': 'audio/ogg',
    '.flac': 'audio/flac',
  };
  return map[ext] ?? 'application/octet-stream';
}

/** 判断是否为可接受的视频文件（客户端上传前 & 服务端落盘前共用） */
export function isVideoFile(name: string, mimeType: string): boolean {
  if (mimeType.startsWith('video/')) return true;
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  if (!m) return false;
  return (VIDEO_EXTS as readonly string[]).includes(`.${m[1].toLowerCase()}`);
}

/** 判断是否为可接受的 HTML 文件（扩展名判别，与服务端 validateUploadFile 的 ext 规则一致） */
export function isHtmlFile(name: string): boolean {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  if (!m) return false;
  return (HTML_EXTS as readonly string[]).includes(`.${m[1].toLowerCase()}`);
}

/** 判断是否为可接受的图片文件（扩展名或 MIME 判别；SVG 随图片链路支持） */
export function isImageFile(name: string, mimeType?: string): boolean {
  if (mimeType && mimeType.startsWith('image/')) return true;
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  if (!m) return false;
  return (IMAGE_EXTS as readonly string[]).includes(`.${m[1].toLowerCase()}`);
}

/** 判断是否为可导入的内容文件（视频、单文件 HTML、图片或 zip 资源包） */
export function isContentFile(name: string, mimeType: string): boolean {
  return isVideoFile(name, mimeType) || isHtmlFile(name) || isImageFile(name, mimeType) || isZipFile(name);
}

/** 判断是否为 zip 资源包（多文件 HTML 页面，Step B） */
export function isZipFile(name: string): boolean {
  return /\.zip$/i.test(name);
}

/**
 * 客户端上传预检：返回错误信息（null 表示通过）。
 * 与服务端 validateUploadFile 保持同一套规则，提前拦截以免浪费一次请求。
 */
export function validateClientFile(file: { name: string; type: string; size: number }): string | null {
  if (file.size === 0) return '文件内容为空';
  if (isHtmlFile(file.name)) {
    if (file.size > MAX_HTML_SIZE) return 'HTML 文件超过 10MB 大小限制';
    return null;
  }
  if (isZipFile(file.name)) {
    if (file.size > MAX_BUNDLE_SIZE) return 'zip 包超过 50MB 大小限制';
    return null;
  }
  if (isImageFile(file.name, file.type)) {
    if (file.size > MAX_IMAGE_SIZE) return '图片文件超过 20MB 大小限制';
    return null;
  }
  if (!isVideoFile(file.name, file.type)) return '仅支持视频、图片或单文件 HTML';
  if (file.size > MAX_FILE_SIZE) return '文件超过 200MB 大小限制';
  return null;
}

/** 字节数格式化为可读文本 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
