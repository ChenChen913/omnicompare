/**
 * 整实例恢复
 * POST /api/backup/restore  请求体：备份 zip（与导入格式相同）
 *
 * 语义：**新增恢复**，每个项目生成新 id 后落地，绝不覆盖或删除现有项目。
 * 这样即使导入包有问题，也不会毁掉正在使用的数据；确认无误后再手动删除旧项目即可。
 */
import { NextRequest } from 'next/server';
import { handleImportPost } from '@/lib/backup-http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 600;

export async function POST(req: NextRequest) {
  return handleImportPost(req);
}
