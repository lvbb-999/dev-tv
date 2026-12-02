import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchUpstream } from '@/lib/fetch-utils';
import { withEdgeCache } from '@/lib/edge-cache';
import { withRequestBudget, budgetRemaining } from '@/lib/request-budget';
import { cmsRequestHeaders } from '@/lib/cms-parser';
import {
  LIBRARY_SOURCES,
  filterAndSortLibrary,
  libraryFacets,
  mapLibraryItems,
  type LibraryItem,
  type LibraryResponse,
} from '@/lib/library-catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE_TTL_SECONDS = 30 * 60;

async function handleGet(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const sp = new URL(req.url).searchParams;
  const sourceKey = sp.get('source') || 'maoyan';
  const type = sp.get('type') || 'hot';
  const genre = sp.get('genre') || '';
  const area = sp.get('area') || '';
  const sort = sp.get('sort') || 'hot';
  const page = Math.min(20, Math.max(1, parseInt(sp.get('pg') || '1', 10) || 1));

  const source = LIBRARY_SOURCES[sourceKey];
  if (!source) {
    return NextResponse.json({ error: '未知的资源片库' }, { status: 400 });
  }
  const cat = source.categories.find((c) => c.key === type) || source.categories[0];

  const cacheKey = `library:v1:${sourceKey}:${cat.key}:${genre}:${area}:${sort}:${page}`;
  const cached = await withEdgeCache(cacheKey, CACHE_TTL_SECONDS, async () => {
    const base = source.api.replace(/\/+$/, '');
    const origin = new URL(base).origin;
    const headers = {
      'User-Agent':
        process.env.USER_AGENT ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      Referer: `${origin}/`,
      ...cmsRequestHeaders(),
    };

    const rawLists: unknown[][] = [];
    let pageCount = 1;
    let total = 0;
    // 预算充足时多拉一页，题材/地区筛选才有足够样本；预算紧张时只拉一页。
    const pagesToFetch = budgetRemaining() === null || (budgetRemaining() ?? 0) >= 12 ? 2 : 1;
    for (let i = 0; i < pagesToFetch; i++) {
      try {
        const res = await fetchUpstream(`${base}?${cat.params}&pg=${page + i}`, {
          timeoutMs: 12000,
          retries: 0,
          headers,
        });
        if (!res.ok) continue;
        const data = (await res.json()) as {
          list?: unknown[];
          pagecount?: number | string;
          total?: number | string;
        };
        const list = Array.isArray(data.list) ? data.list : [];
        if (list.length === 0) continue;
        rawLists.push(list);
        if (i === 0) {
          pageCount = Math.max(1, parseInt(String(data.pagecount ?? '1'), 10) || 1);
          total = parseInt(String(data.total ?? list.length), 10) || list.length;
        }
      } catch {
        /* 单页失败只丢该页，其余结果照常返回 */
      }
    }

    let items: LibraryItem[] = rawLists.flatMap((list) => mapLibraryItems(list, source));
    // 按 id 去重（第二页可能与第一页重叠）
    const seen = new Set<string>();
    items = items.filter((item) => {
      if (!item.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    items = filterAndSortLibrary(items, { genre, area, sort });

    const payload: LibraryResponse = {
      items,
      page,
      pageCount,
      total: total || items.length,
      facets: libraryFacets(items),
      sourceLabel: source.label,
      partial: rawLists.length < pagesToFetch && items.length > 0,
    };
    return payload;
  });

  return NextResponse.json(cached.value, {
    headers: {
      'Cache-Control': cached.cacheControl,
      'X-Library-Cache': cached.hit ? 'HIT' : 'MISS',
    },
  });
}

export async function GET(req: Request) {
  return withRequestBudget(50, () => handleGet(req));
}
