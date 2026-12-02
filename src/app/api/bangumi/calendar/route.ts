import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchBangumiCalendar } from '@/lib/bangumi';
import { withEdgeCache } from '@/lib/edge-cache';

export const runtime = 'nodejs';

/** Bangumi 每日放送（免 key）：服务端直连 + 缓存，作为首页推荐的备用数据源 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  try {
    const cached = await withEdgeCache('bangumi:calendar:v1', 6 * 60 * 60, () => fetchBangumiCalendar());
    const days = cached.value;
    return NextResponse.json(
      {
        days: Object.entries(days).map(([weekday, items]) => ({ weekday: Number(weekday), items })),
      },
      { headers: { 'Cache-Control': cached.cacheControl, 'X-Edge-Cache': cached.hit ? 'HIT' : 'MISS' } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '新番放送表获取失败' },
      { status: 502 }
    );
  }
}
