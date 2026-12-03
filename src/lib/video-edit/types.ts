/**
 * 视频剪辑工作台的数据模型（项目级持久化，schema v2 扩展字段）。
 *
 * 设计约束：
 * - 只引用项目内已存在的视频文件名（uuid.ext），不复制原始文件；
 * - 所有时长单位为秒，入/出点相对原始视频；
 * - `end <= start` 视为「到片尾」（由服务端 ffprobe 补齐）；
 * - 旧项目没有 edit 字段时完全等价于「未配置」，不影响读写。
 */

export type EditTransition = 'none' | 'fade' | 'zoom' | 'slide';
export type EditTextPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';
export type EditFontFamily = 'sans' | 'serif' | 'mono';
export type EditFontWeight = 'normal' | 'bold';

export interface EditTextStyle {
  fontFamily: EditFontFamily;
  /** 1080p 画布上的像素字号 */
  fontSize: number;
  fontWeight: EditFontWeight;
  color: string;
  backgroundColor: string;
  /** 0-100 */
  backgroundOpacity: number;
  strokeColor: string;
  /** 0-8 px */
  strokeWidth: number;
  shadow: boolean;
  position: EditTextPosition;
  visible: boolean;
}

/** 单片段文字内容开关（模型信息来自评测/条目，不要求重复填写） */
export interface EditClipText {
  showModel: boolean;
  showVersion: boolean;
  showCost: boolean;
  showDuration: boolean;
  showRating: boolean;
  showNotes: boolean;
  /** 用户补充备注；showNotes 时才进入成片 */
  note: string;
  /** 单片段样式覆盖（只覆盖给出的字段） */
  style?: Partial<EditTextStyle>;
}

export interface EditClip {
  /** 稳定锚点 = 视频文件名（uuid.ext，项目内唯一） */
  filename: string;
  model: string;
  modelVersion: string;
  costUSD: number | null;
  durationMs: number | null;
  rating: number | null;
  notes: string;
  prompt: string;
  /** 秒；end <= start 表示到片尾 */
  start: number;
  end: number;
  enabled: boolean;
  /** 与前一段的转场（第一段在无片头时忽略） */
  transition: EditTransition;
  /** 秒，0-2 */
  transitionDuration: number;
  text: EditClipText;
}

export interface EditIntro {
  enabled: boolean;
  /** 秒，0.5-10 */
  duration: number;
  /** #rrggbb */
  borderColor: string;
  /** 0-20 px */
  borderWidth: number;
  topic: string;
  showTopic: boolean;
  showModelNames: boolean;
}

export interface EditOutput {
  width: 1920;
  height: 1080;
  fps: 30;
  /** 目前只支持 mp4/h264；字段保留给未来扩展 */
  format: 'mp4';
  videoCodec: 'h264';
  mute: boolean;
  quality: 'high';
}

export interface EditConfig {
  version: 1;
  clips: EditClip[];
  intro: EditIntro;
  textStyle: EditTextStyle;
  progress: { show: boolean };
  /** 新片段默认转场；已有片段可单独覆盖 */
  defaultTransition: EditTransition;
  defaultTransitionDuration: number;
  output: EditOutput;
  updatedAt?: string;
}

export function defaultEditTextStyle(): EditTextStyle {
  return {
    fontFamily: 'sans',
    fontSize: 40,
    fontWeight: 'bold',
    color: '#ffffff',
    backgroundColor: '#000000',
    backgroundOpacity: 55,
    strokeColor: '#000000',
    strokeWidth: 0,
    shadow: true,
    position: 'bottom-left',
    visible: true,
  };
}

export function defaultClipText(): EditClipText {
  return {
    showModel: true,
    showVersion: true,
    showCost: true,
    showDuration: true,
    showRating: true,
    showNotes: false,
    note: '',
  };
}

export function defaultEditConfig(): EditConfig {
  return {
    version: 1,
    clips: [],
    intro: {
      enabled: true,
      duration: 2,
      borderColor: '#ef4444',
      borderWidth: 6,
      topic: '',
      showTopic: true,
      showModelNames: true,
    },
    textStyle: defaultEditTextStyle(),
    progress: { show: true },
    defaultTransition: 'fade',
    defaultTransitionDuration: 0.5,
    output: {
      width: 1920,
      height: 1080,
      fps: 30,
      format: 'mp4',
      videoCodec: 'h264',
      mute: false,
      quality: 'high',
    },
  };
}
