import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchHotList, isHotListId } from '@/lib/douban-weekly';
import { withEdgeCache } from '@/lib/edge-cache';

export const runtime = 'nodejs';

/** 影视热榜（经 60s API 免 key）：豆瓣五个周榜 + 百度热播剧，服务端转发 + 缓存 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const id = new URL(req.url).searchParams.get('id') || '';
  if (!isHotListId(id)) {
    return NextResponse.json({ error: `未知榜单: ${id.slice(0, 30)}` }, { status: 400 });
  }

  try {
    const cached = await withEdgeCache(`hotlist:v1:${id}`, 60 * 60, () => fetchHotList(id));
    return NextResponse.json(
      { items: cached.value },
      { headers: { 'Cache-Control': cached.cacheControl, 'X-Edge-Cache': cached.hit ? 'HIT' : 'MISS' } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '榜单获取失败' },
      { status: 502 }
    );
  }
}
