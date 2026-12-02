import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchUpstream } from '@/lib/fetch-utils';
import { withEdgeCache } from '@/lib/edge-cache';
import { withRequestBudget } from '@/lib/request-budget';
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
const PAGE_SIZE = 24;
const UPSTREAM_PAGES_BASE = 4;
const UPSTREAM_PAGES_MAX = 8;

interface RawPage {
  list: unknown[];
  pagecount: number;
  total: number;
}

async function fetchRawPage(
  source: { api: string; key: string },
  cat: { key: string; params: string },
  upstreamPg: number,
  headers: Record<string, string>,
): Promise<RawPage | null> {
  const base = source.api.replace(/\/+$/, '');
  const cacheKey = `library:rp:v2:${source.key}:${cat.key}:${upstreamPg}`;
  const cached = await withEdgeCache(cacheKey, CACHE_TTL_SECONDS, async () => {
    const res = await fetchUpstream(`${base}?${cat.params}&pg=${upstreamPg}`, {
      timeoutMs: 12000,
      retries: 0,
      headers,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      list?: unknown[];
      pagecount?: number | string;
      total?: number | string;
    };
    return {
      list: Array.isArray(data.list) ? data.list : [],
      pagecount: Math.max(1, parseInt(String(data.pagecount ?? '1'), 10) || 1),
      total: parseInt(String(data.total ?? 0), 10) || 0,
    } satisfies RawPage;
  });
  return cached.value;
}

async function handleGet(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const sp = new URL(req.url).searchParams;
  const sourceKey = sp.get('source') || 'maoyan';
  const type = sp.get('type') || 'hot';
  const genre = sp.get('genre') || '';
  const area = sp.get('area') || '';
  const sort = sp.get('sort') || 'hot';
  const page = Math.min(50, Math.max(1, parseInt(sp.get('pg') || '1', 10) || 1));

  const source = LIBRARY_SOURCES[sourceKey];
  if (!source) {
    return NextResponse.json({ error: '未知的资源片库' }, { status: 400 });
  }
  const cat = source.categories.find((c) => c.key === type) || source.categories[0];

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

  // 抓取上游页面构建样本池：不把 genre/area/sort 放进原始缓存键，避免筛选组合各自缓存空结果。
  const wantUpstream = Math.min(
    UPSTREAM_PAGES_MAX,
    UPSTREAM_PAGES_BASE + Math.max(0, page - 1),
  );
  const upstreamPages: number[] = [];
  for (let i = 1; i <= wantUpstream; i++) upstreamPages.push(i);

  const results = await Promise.allSettled(
    upstreamPages.map((n) => fetchRawPage(source, cat, n, headers)),
  );

  const rawPages: RawPage[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) rawPages.push(r.value);
  }

  const upstreamPageCount = rawPages[0]?.pagecount ?? 1;
  const upstreamTotal = rawPages[0]?.total ?? 0;

  let pool: LibraryItem[] = rawPages.flatMap((p) => mapLibraryItems(p.list, source));
  const seen = new Set<string>();
  pool = pool.filter((item) => {
    if (!item.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  const facets = libraryFacets(pool);
  const filtered = filterAndSortLibrary(pool, { genre, area, sort });
  const totalFiltered = filtered.length;
  const pageCount = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  // 若当前池已到末尾但上游还有页，允许前端继续请求下一页（会触发抓更多上游页）
  const hasMoreUpstream = wantUpstream < upstreamPageCount;
  const effectivePageCount = hasMoreUpstream ? Math.max(pageCount, page + 1) : pageCount;
  const start = (page - 1) * PAGE_SIZE;
  const items = filtered.slice(start, start + PAGE_SIZE);

  const payload: LibraryResponse = {
    items,
    page,
    pageCount: effectivePageCount,
    total: upstreamTotal || totalFiltered,
    facets,
    sourceLabel: source.label,
    partial: rawPages.length < upstreamPages.length && pool.length > 0,
  };

  return NextResponse.json(payload, {
    headers: {
      'Cache-Control': 'no-store',
      'X-Library-Pool': String(pool.length),
      'X-Library-Upstream-Pages': String(rawPages.length),
    },
  });
}

export async function GET(req: Request) {
  return withRequestBudget(50, () => handleGet(req));
}
