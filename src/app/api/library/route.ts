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
const UPSTREAM_PAGES_BASE = 3;
const UPSTREAM_PAGES_MAX = 6;

interface RawPage {
  list: unknown[];
  pagecount: number;
  total: number;
}

async function fetchRawPage(
  source: { api: string; key: string },
  queryStr: string,
  upstreamPg: number,
  headers: Record<string, string>,
): Promise<RawPage | null> {
  const base = source.api.replace(/\/+$/, '');
  const cacheKey = `library:rp:v3:${source.key}:${queryStr}:${upstreamPg}`;
  const cached = await withEdgeCache(cacheKey, CACHE_TTL_SECONDS, async () => {
    const res = await fetchUpstream(`${base}?${queryStr}&pg=${upstreamPg}`, {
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
    const list = Array.isArray(data.list) ? data.list : [];
    // 避免把上游临时异常返回的空列表写入长期缓存
    if (list.length === 0 && upstreamPg === 1) {
      throw new Error('Empty list from upstream');
    }
    return {
      list,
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
  // 默认改为字段最完整的量子资源，避免猫眼/360部分接口缺字段导致筛选为空
  const sourceKey = sp.get('source') || 'lizi';
  const type = sp.get('type') || 'hot';
  const genre = sp.get('genre') || '';
  const area = sp.get('area') || '';
  const sort = sp.get('sort') || 'hot';
  const page = Math.min(50, Math.max(1, parseInt(sp.get('pg') || '1', 10) || 1));

  const source = LIBRARY_SOURCES[sourceKey] || LIBRARY_SOURCES.lizi;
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

  // 构建透传给 MacCMS 上游的查询参数
  const upstreamParams = new URLSearchParams(cat.params);
  const hasAreaFilter = Boolean(area && area !== '全部' && area !== '其他');
  const hasGenreFilter = Boolean(genre && genre !== '全部' && genre !== '其他');
  if (hasAreaFilter) upstreamParams.set('area', area);
  if (hasGenreFilter) upstreamParams.set('class', genre);

  const wantUpstream = Math.min(
    UPSTREAM_PAGES_MAX,
    UPSTREAM_PAGES_BASE + Math.max(0, page - 1),
  );
  const upstreamPages: number[] = [];
  for (let i = 1; i <= wantUpstream; i++) upstreamPages.push(i);

  let results = await Promise.allSettled(
    upstreamPages.map((n) => fetchRawPage(source, upstreamParams.toString(), n, headers)),
  );

  const rawPages: RawPage[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) rawPages.push(r.value);
  }

  let upstreamFiltered = hasAreaFilter || hasGenreFilter;

  // 兜底机制：如果部分采集站不支持 area/class 透传参数导致返回空，则回退拉取基础分类并在本地内存过滤
  if (rawPages.length === 0 && upstreamFiltered) {
    upstreamFiltered = false;
    results = await Promise.allSettled(
      upstreamPages.map((n) => fetchRawPage(source, cat.params, n, headers)),
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) rawPages.push(r.value);
    }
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
  const filtered = filterAndSortLibrary(pool, { genre, area, sort, upstreamFiltered });
  const totalFiltered = filtered.length;
  const pageCount = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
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
