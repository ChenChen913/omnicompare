/**
 * 项目导入（ZIP）——逻辑见 src/lib/backup-http.ts
 * POST /api/projects/import?dryRun=1 预览；POST 落盘（新增，不覆盖）
 */
import { NextRequest } from 'next/server';
import { handleImportPost } from '@/lib/backup-http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 600;

export async function POST(req: NextRequest) {
  return handleImportPost(req);
}
