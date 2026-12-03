import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { VideoWall } from '@/components/video/video-wall';
import { SESSION_COOKIE, isAuthEnabled, verifySessionToken } from '@/lib/auth';

/**
 * 首页（服务端鉴权门禁）：启用 OMNI_ACCESS_PASSWORD 时，未登录的页面请求
 * 直接重定向到 /login，而不是先渲染一个全靠前端隐藏的空壳。
 */
export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (isAuthEnabled()) {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!verifySessionToken(token)) {
      const { next } = await searchParams;
      const target = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/';
      redirect(`/login?next=${encodeURIComponent(target)}`);
    }
  }
  return <VideoWall />;
}
