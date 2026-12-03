/**
 * 项目剪辑配置 API
 * GET  /api/projects/[id]/edit → 读取（无配置时按项目视频生成初始片段）
 * PATCH /api/projects/[id]/edit → 保存片段顺序/入出点/片头/文字/输出设置
 */
import { NextRequest, NextResponse } from 'next/server';
import { readProject, withProjectLock, writeProject } from '@/lib/project-store';
import { resolveProjectId } from '@/lib/v2-project-param';
import { normalizeEditConfig, validateOutputRequest } from '@/lib/video-edit/normalize';
import { syncConfigWithProject, videoMeta } from '@/lib/video-edit/project';
import { probeMedia, resolveProjectVideo } from '@/lib/video-edit/ffmpeg';

export const dynamic = 'force-dynamic';

const noStore = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
} as const;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;
  const project = await readProject(id);
  const allowed = new Set(
    project.items.filter((it) => it.kind === 'video').map((it) => it.file.filename),
  );
  // 始终与项目视频清单同步：保留用户已排好的片段顺序/设置，把后来上传的视频
  // 追加到末尾；已删除视频的引用在这里被过滤（不写回，避免 GET 与 PATCH 竞争）。
  const config = syncConfigWithProject(project, project.edit ?? null);
  const missing = project.edit
    ? project.edit.clips.filter((clip) => !allowed.has(clip.filename)).map((clip) => clip.filename)
    : [];
  const durations: Record<string, number> = {};
  // 限制并发 ffprobe，避免项目视频较多时一次打开编辑器拉起过多子进程
  const filenames = [...allowed];
  for (let i = 0; i < filenames.length; i += 4) {
    await Promise.all(
      filenames.slice(i, i + 4).map(async (filename) => {
        try {
          const absolute = await resolveProjectVideo(project, filename);
          const probe = await probeMedia(absolute);
          if (probe.duration > 0) durations[filename] = probe.duration;
        } catch {
          /* 媒体探测失败不阻塞配置读取；前端会退回 <video> metadata */
        }
      }),
    );
  }
  // 已删除视频的引用在读取时过滤（返回 missing 提示）；不在这里写回，避免 GET 与 PATCH 竞争。
  return NextResponse.json(
    {
      config,
      videos: videoMeta(project),
      durations,
      hasSavedConfig: Boolean(project.edit),
      missing,
    },
    { headers: noStore },
  );
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const resolved = await resolveProjectId(id, req);
  if (resolved.error) return resolved.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: '请求体格式错误' }, { status: 400, headers: noStore });
  const raw = body.config ?? body;
  const outputError = validateOutputRequest((raw as Record<string, unknown>).output);
  if (outputError) return NextResponse.json({ error: outputError }, { status: 400, headers: noStore });

  return withProjectLock(id, async () => {
    const project = await readProject(id);
    const allowed = new Set(
      project.items.filter((it) => it.kind === 'video').map((it) => it.file.filename),
    );
    const config = normalizeEditConfig(raw, allowed);
    config.updatedAt = new Date().toISOString();
    project.edit = config;
    project.updatedAt = new Date().toISOString();
    await writeProject(project);
    return NextResponse.json({ config, missing: [] }, { headers: noStore });
  });
}
