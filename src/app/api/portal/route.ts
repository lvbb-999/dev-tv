import { NextResponse } from 'next/server';
import { cmsRequestHeaders } from '@/lib/cms-parser';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';

export const runtime = 'nodejs';

interface SourceConfigItem {
  label: string;
  hint: string;
  api: string;
  categories: { key: string; title: string; enTitle: string; params: string }[];
}

const PORTAL_SOURCES: Record<string, SourceConfigItem> = {
  portal1: {
    label: '猫眼资源（默认）',
    hint: '更新快 · 含热门短剧',
    api: 'https://api.maoyanapi.top/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '正在热播', enTitle: 'Trending', params: 'ac=videolist' },
      { key: 'movie', title: '热门电影', enTitle: 'Movies', params: 'ac=videolist&t=11' },
      { key: 'tv', title: '国产剧集', enTitle: 'TV Series', params: 'ac=videolist&t=13' },
      { key: 'overseas', title: '日韩欧美剧', enTitle: 'Global Series', params: 'ac=videolist&t=15' },
      { key: 'variety', title: '热门综艺', enTitle: 'Variety', params: 'ac=videolist&t=34' },
      { key: 'anime', title: '精品动漫', enTitle: 'Anime', params: 'ac=videolist&t=38' },
      { key: 'drama', title: '爽文短剧', enTitle: 'Short Drama', params: 'ac=videolist&t=46' },
    ],
  },
  portal2: {
    label: '360资源（超大片库）',
    hint: '7.6万部全品类资源',
    api: 'https://360zy.com/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '正在热播', enTitle: 'Trending', params: 'ac=videolist' },
      { key: 'movie', title: '热门电影', enTitle: 'Movies', params: 'ac=videolist&t=6' },
      { key: 'tv', title: '国产剧集', enTitle: 'TV Series', params: 'ac=videolist&t=13' },
      { key: 'overseas', title: '海外剧场', enTitle: 'Global Series', params: 'ac=videolist&t=16' },
      { key: 'variety', title: '热门综艺', enTitle: 'Variety', params: 'ac=videolist&t=34' },
      { key: 'anime', title: '精品动漫', enTitle: 'Anime', params: 'ac=videolist&t=40' },
      { key: 'drama', title: '爽文短剧', enTitle: 'Short Drama', params: 'ac=videolist&t=46' },
    ],
  },
  portal3: {
    label: '奇迹云 4K（超清专区）',
    hint: '精选真 4K 电影/剧集/国漫',
    api: 'http://cmsyun2.qijiyun.vip/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '4K 精选推荐', enTitle: '4K Trending', params: 'ac=videolist' },
      { key: 'movie', title: '4K 电影', enTitle: '4K Movies', params: 'ac=videolist&t=20' },
      { key: 'tv', title: '4K 剧集', enTitle: '4K Series', params: 'ac=videolist&t=21' },
      { key: 'anime', title: '4K 国漫', enTitle: '4K Anime', params: 'ac=videolist&t=1' },
    ],
  },
};

export interface PortalItem {
  id: string;
  title: string;
  poster: string;
  rate: string;
  remarks: string;
  year: string;
  area: string;
  blurb: string;
}

export interface PortalSection {
  key: string;
  title: string;
  enTitle: string;
  items: PortalItem[];
  page?: number;
  pageCount?: number;
  total?: number;
}

const PORTAL_CACHE_TTL = 30 * 60 * 1000; // 30 分钟内存缓存

function mapVodList(rawList: unknown[], limit: number): PortalItem[] {
  return rawList.slice(0, limit).map((raw) => {
    const item = raw as Record<string, unknown>;
    const rawContent = String(item.vod_blurb || item.vod_content || '');
    const cleanBlurb = rawContent.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const rawScore = String(item.vod_score || '');

    return {
      id: String(item.vod_id || Math.random()),
      title: String(item.vod_name || '未知影片'),
      poster: String(item.vod_pic || ''),
      rate: Number(rawScore) > 0 ? rawScore : '',
      remarks: String(item.vod_remarks || 'HD'),
      year: String(item.vod_year || '2026'),
      area: String(item.vod_area || '大陆'),
      blurb: cleanBlurb.slice(0, 110) || '点击立即搜索全网高清播放源',
    };
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sourceKey = searchParams.get('source') || 'portal1';
  const singleCatKey = searchParams.get('cat');
  const page = Math.max(1, parseInt(searchParams.get('pg') || '1', 10) || 1);
  const keysParam = searchParams.get('keys');

  const cacheKey = `portal:${sourceKey}:${singleCatKey || ''}:${page}:${keysParam || 'all'}`;
  const cached = getCache<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=300' },
    });
  }

  const selected = PORTAL_SOURCES[sourceKey] || PORTAL_SOURCES.portal1;
  const base = selected.api.trim().replace(/\/+$/, '');
  const origin = new URL(base).origin;

  const reqHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    Referer: `${origin}/`,
    ...cmsRequestHeaders(),
  };

  if (singleCatKey) {
    const cat = selected.categories.find((c) => c.key === singleCatKey);
    if (!cat) {
      return NextResponse.json({ section: null, error: '当前数据源暂无该分类' }, { status: 200 });
    }
    try {
      const res = await fetchUpstream(`${base}?${cat.params}&pg=${page}`, {
        timeoutMs: 12000,
        headers: reqHeaders,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const rawList = Array.isArray(data?.list) ? data.list : [];
      const pageCount = Math.max(1, parseInt(String(data?.pagecount ?? '1'), 10) || 1);
      const total = parseInt(String(data?.total ?? rawList.length), 10) || rawList.length;

      const payload = {
        section: {
          key: cat.key,
          title: cat.title,
          enTitle: cat.enTitle,
          items: mapVodList(rawList, 30),
          page,
          pageCount,
          total,
        },
      };
      if (rawList.length > 0) setCache(cacheKey, payload, PORTAL_CACHE_TTL);

      return NextResponse.json(payload, {
        headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=300' },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载失败';
      return NextResponse.json({ section: null, error: `分类加载失败：${msg}` }, { status: 200 });
    }
  }

  const filterKeys = keysParam ? new Set(keysParam.split(',').map((k) => k.trim())) : null;
  const targetCategories = filterKeys
    ? selected.categories.filter((c) => filterKeys.has(c.key))
    : selected.categories;

  try {
    const sections: PortalSection[] = [];
    const errors: string[] = [];

    // 单线程逐个顺序请求，彻底杜绝触发采集站防 CC 并发拦截
    for (const cat of targetCategories) {
      try {
        const res = await fetchUpstream(`${base}?${cat.params}&pg=1`, {
          timeoutMs: 12000,
          headers: reqHeaders,
        });
        if (!res.ok) {
          errors.push(`${cat.title}:HTTP ${res.status}`);
          continue;
        }
        const data = await res.json();
        const rawList = Array.isArray(data?.list) ? data.list : [];
        if (rawList.length === 0) {
          errors.push(`${cat.title}:空列表`);
          continue;
        }

        sections.push({
          key: cat.key,
          title: cat.title,
          enTitle: cat.enTitle,
          items: mapVodList(rawList, 12),
        });
      } catch (err) {
        errors.push(`${cat.title}:${err instanceof Error ? err.message : '超时'}`);
      }
    }

    if (sections.length === 0) {
      return NextResponse.json(
        {
          sections: [],
          error: `「${selected.label}」未返回数据（${errors.slice(0, 2).join('；')}）`,
        },
        { status: 200 }
      );
    }

    const payload = { sections };
    setCache(cacheKey, payload, PORTAL_CACHE_TTL);

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=600' },
    });
  } catch {
    return NextResponse.json(
      { sections: [], error: '门户数据加载失败，请尝试切换其他首页源' },
      { status: 500 }
    );
  }
}
