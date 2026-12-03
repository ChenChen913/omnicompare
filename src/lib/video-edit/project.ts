/**
 * 项目 → 剪辑配置的初始映射与失效引用清理。
 * 只从项目清单读取视频条目和已有评测，不要求用户重复填写模型信息。
 */
import { ContentItem, Project } from '@/lib/types';
import {
  EditClip,
  EditConfig,
  defaultClipText,
  defaultEditConfig,
} from './types';
import { normalizeEditConfig } from './normalize';

type VideoItem = Extract<ContentItem, { kind: 'video' }>;

export function projectVideoItems(project: Project): VideoItem[] {
  return project.items
    .filter((item): item is VideoItem => item.kind === 'video')
    .sort((a, b) => a.order - b.order);
}

export function clipFromItem(item: VideoItem, index: number): EditClip {
  const evalData = item.eval;
  return {
    filename: item.file.filename,
    model: evalData?.model?.trim() || item.title.trim() || `模型 ${index + 1}`,
    modelVersion: evalData?.modelVersion?.trim() || '',
    costUSD: evalData?.costUSD ?? null,
    durationMs: evalData?.durationMs ?? null,
    rating: evalData?.rating ?? null,
    notes: evalData?.notes?.trim() || '',
    prompt: evalData?.prompt?.trim() || '',
    start: 0,
    end: 0,
    enabled: true,
    transition: index === 0 ? 'none' : 'fade',
    transitionDuration: 0.5,
    text: defaultClipText(),
  };
}

/** 新建/补齐配置：保留已有片段设置，移除已不存在的视频，按项目顺序追加新视频 */
export function syncConfigWithProject(project: Project, raw?: EditConfig | null): EditConfig {
  const base = raw ? normalizeEditConfig(raw) : defaultEditConfig();
  const items = projectVideoItems(project);
  const byFilename = new Map(items.map((item) => [item.file.filename, item]));
  const existing = new Map(base.clips.map((clip) => [clip.filename, clip]));
  // 保留用户已设置的顺序；新视频按项目顺序追加到末尾
  const ordered = base.clips.filter((clip) => byFilename.has(clip.filename));
  const known = new Set(ordered.map((clip) => clip.filename));
  for (const item of items) {
    if (!known.has(item.file.filename)) {
      const clip = clipFromItem(item, ordered.length);
      if (ordered.length > 0) {
        clip.transition = base.defaultTransition;
        clip.transitionDuration = base.defaultTransitionDuration;
      }
      ordered.push(clip);
      known.add(item.file.filename);
    }
  }
  const clips = ordered.map((clip) => {
    const item = byFilename.get(clip.filename)!;
    const old = existing.get(clip.filename);
    if (!old) return clip;
    // 评测信息是主数据：项目里的值优先，但用户在剪辑台手填的备注/文字开关保留
    return {
      ...old,
      model: item.eval?.model?.trim() || item.title.trim() || old.model,
      modelVersion: item.eval?.modelVersion?.trim() || old.modelVersion,
      costUSD: item.eval?.costUSD ?? old.costUSD,
      durationMs: item.eval?.durationMs ?? old.durationMs,
      rating: item.eval?.rating ?? old.rating,
      notes: old.notes || item.eval?.notes?.trim() || '',
      prompt: item.eval?.prompt?.trim() || old.prompt,
    };
  });
  const firstPrompt = items.find((item) => item.eval?.prompt?.trim())?.eval?.prompt?.trim();
  const topic = base.intro.topic || firstPrompt || project.name;
  return {
    ...base,
    clips,
    intro: { ...base.intro, topic },
    updatedAt: base.updatedAt,
  };
}

/** GET /edit 返回的展示元数据 */
export interface EditVideoMeta {
  filename: string;
  title: string;
  model: string;
  modelVersion: string;
  costUSD: number | null;
  durationMs: number | null;
  rating: number | null;
  notes: string;
  prompt: string;
  originalName: string;
  size: number;
}

export function videoMeta(project: Project): EditVideoMeta[] {
  return projectVideoItems(project).map((item) => ({
    filename: item.file.filename,
    title: item.title,
    model: item.eval?.model?.trim() || item.title.trim(),
    modelVersion: item.eval?.modelVersion?.trim() || '',
    costUSD: item.eval?.costUSD ?? null,
    durationMs: item.eval?.durationMs ?? null,
    rating: item.eval?.rating ?? null,
    notes: item.eval?.notes?.trim() || '',
    prompt: item.eval?.prompt?.trim() || '',
    originalName: item.file.originalName,
    size: item.file.size,
  }));
}

/** 用项目现存视频文件名过滤配置，返回清理后的配置与失效数量 */
export function pruneConfig(project: Project, config: EditConfig): { config: EditConfig; missing: string[] } {
  const allowed = new Set(projectVideoItems(project).map((item) => item.file.filename));
  const missing = config.clips.filter((clip) => !allowed.has(clip.filename)).map((clip) => clip.filename);
  const pruned = normalizeEditConfig(config, allowed);
  return { config: pruned, missing };
}
