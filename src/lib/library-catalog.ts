/**
 * 资源片库：内置门户源配置 + 列表字段归一化 + 筛选/排序。
 */

export interface LibraryCategory {
  key: string;
  title: string;
  params: string;
}

export interface LibrarySourceConfig {
  key: string;
  label: string;
  hint: string;
  api: string;
  categories: LibraryCategory[];
}

export const LIBRARY_SOURCES: Record<string, LibrarySourceConfig> = {
  lizi: {
    key: 'lizi',
    label: '量子资源',
    hint: '字段最全 · 筛选最准（推荐）',
    api: 'https://lziapi.com',
    categories: [
      { key: 'hot', title: '全部', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=1' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=2' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=3' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=4' },
      { key: 'drama', title: '短剧', params: 'ac=videolist&t=46' },
    ],
  },
  feifan: {
    key: 'feifan',
    label: '非凡资源',
    hint: '老牌综合站 · 更新快',
    api: 'https://cj.ffzyapi.com/api.php/provide/vod/',
    categories: [
      { key: 'hot', title: '全部', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=1' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=2' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=3' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=4' },
      { key: 'drama', title: '短剧', params: 'ac=videolist&t=36' },
    ],
  },
  maoyan: {
    key: 'maoyan',
    label: '猫眼资源',
    hint: '更新快 · 同步热播',
    api: 'https://api.maoyanapi.top/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '全部', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=1' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=2' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=3' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=4' },
      { key: 'drama', title: '短剧', params: 'ac=videolist&t=46' },
    ],
  },
  zy360: {
    key: 'zy360',
    label: '360资源',
    hint: '老牌大站 · 全品类',
    api: 'https://360zy.com/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '全部', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=1' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=2' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=3' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=4' },
      { key: 'drama', title: '短剧', params: 'ac=videolist&t=46' },
    ],
  },
};

export const LIBRARY_TYPE_LABELS: Record<string, string> = {
  hot: '全部',
  movie: '电影',
  tv: '电视剧',
  variety: '综艺',
  anime: '动漫',
  drama: '短剧',
};

export const LIBRARY_SORT_LABELS: Record<string, string> = {
  hot: '最热',
  new: '最新',
  score: '高分',
};

export const LIBRARY_GENRES = [
  '喜剧', '爱情', '动作', '惊悚', '悬疑', '科幻', '恐怖', '都市', '家庭', '动画', '纪录片', '剧情',
];

export const LIBRARY_AREAS = ['大陆', '香港', '台湾', '日本', '韩国', '欧美', '泰国', '其他'];

export interface LibraryItem {
  id: string;
  title: string;
  poster: string;
  score: number | null;
  year: string;
  area: string;
  genre: string;
  remarks: string;
  hits: number;
  addedAt: number;
  typeName: string;
  sourceKey: string;
  sourceLabel: string;
}

export interface LibraryFacets {
  genres: string[];
  areas: string[];
}

export interface LibraryResponse {
  items: LibraryItem[];
  page: number;
  pageCount: number;
  total: number;
  facets: LibraryFacets;
  sourceLabel: string;
  partial: boolean;
}

export function normalizeGenre(...raw: unknown[]): string {
  const text = raw.map((v) => String(v || '')).join(',');
  let best = '';
  let bestIndex = Number.POSITIVE_INFINITY;
  for (const genre of LIBRARY_GENRES) {
    const idx = text.indexOf(genre);
    if (idx >= 0 && idx < bestIndex) {
      best = genre;
      bestIndex = idx;
    }
  }
  const suffixMatch = text.match(/(喜剧|爱情|动作|惊悚|悬疑|科幻|恐怖|都市|家庭|动画|纪录片|剧情|战争|犯罪|奇幻|冒险|古装|武侠|历史|传记|音乐|歌舞|运动|西部|真人秀|脱口秀)[片剧]?/);
  if (suffixMatch) {
    const g = suffixMatch[1];
    const idx = text.indexOf(suffixMatch[0]);
    if (!best || idx < bestIndex) {
      best = g === '冒险' || g === '战争' ? '动作'
        : g === '犯罪' ? '悬疑'
        : g === '奇幻' ? '科幻'
        : g === '古装' || g === '武侠' || g === '历史' || g === '传记' ? '剧情'
        : g === '真人秀' || g === '脱口秀' ? '喜剧'
        : g;
      bestIndex = idx;
    }
  }
  if (best) return best;
  if (/搞笑/.test(text)) return '喜剧';
  if (/恋爱/.test(text)) return '爱情';
  return '其他';
}

export function normalizeArea(...raw: unknown[]): string {
  const text = raw.map((v) => String(v || '')).join(' ');
  if (/大陆|中国|内地|中国大陆|国产剧|国产动漫|大陆综艺|大陆动漫/.test(text)) return '大陆';
  if (/台湾|台剧|港台剧/.test(text)) return '台湾';
  if (/香港|中国香港|港剧|港漫/.test(text)) return '香港';
  if (/日本|日剧|日韩动漫|日漫/.test(text) && !/韩国|韩剧/.test(text)) return '日本';
  if (/韩国|韩剧|韩漫/.test(text)) return '韩国';
  if (/泰国|泰剧/.test(text)) return '泰国';
  if (/美国|英国|法国|德国|欧洲|加拿大|欧美|好莱坞|印度|西班牙|意大利|海外剧|欧美剧|欧美综艺/.test(text)) return '欧美';
  const trimmed = raw.map((v) => String(v || '').trim()).join('');
  if (!trimmed || trimmed === '未知') return '其他';
  return '其他';
}

export function mapLibraryItems(rawList: unknown[], source: LibrarySourceConfig): LibraryItem[] {
  return rawList.slice(0, 100).map((raw) => {
    const item = raw as Record<string, unknown>;
    const primaryScore = Number(item.vod_score);
    const doubanScore = Number(item.vod_douban_score);
    const score = primaryScore > 0 ? primaryScore : doubanScore > 0 ? doubanScore : 0;
    const blurb = String(item.vod_blurb || item.vod_content || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 110);
    return {
      id: String(item.vod_id || ''),
      title: String(item.vod_name || '未知影片'),
      poster: String(item.vod_pic || ''),
      score: Number.isFinite(score) && score > 0 ? Math.min(10, score) : null,
      year: /^\d{4}$/.test(String(item.vod_year || '')) ? String(item.vod_year) : '',
      area: normalizeArea(item.vod_area, item.type_name),
      genre: normalizeGenre(item.vod_class, item.vod_tag, item.type_name),
      remarks: String(item.vod_remarks || blurb || '正片').slice(0, 30),
      hits: Number(item.vod_hits ?? 0) || 0,
      addedAt: Number(item.vod_time_add ?? 0) || 0,
      typeName: String(item.type_name || ''),
      sourceKey: source.key,
      sourceLabel: source.label,
    };
  });
}

export interface LibraryFilter {
  genre?: string;
  area?: string;
  sort?: string;
  /** 标记是否已由上游接口做过服务端筛选，避免本地二次严格过滤误杀 */
  upstreamFiltered?: boolean;
}

export function filterAndSortLibrary(items: LibraryItem[], filter: LibraryFilter): LibraryItem[] {
  let result = items;
  if (!filter.upstreamFiltered) {
    if (filter.genre && filter.genre !== '全部') {
      result = result.filter((item) => item.genre === filter.genre);
    }
    if (filter.area && filter.area !== '全部') {
      result = result.filter((item) => item.area === filter.area);
    }
  }
  switch (filter.sort) {
    case 'score':
      result = [...result].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.hits - a.hits);
      break;
    case 'new':
      result = [...result].sort((a, b) => b.addedAt - a.addedAt || Number(b.year) - Number(a.year));
      break;
    default:
      break;
  }
  return result;
}

export function libraryFacets(items: LibraryItem[]): LibraryFacets {
  const genres = [...new Set(items.map((i) => i.genre))].sort((a, b) => a.localeCompare(b, 'zh'));
  const areas = [...new Set(items.map((i) => i.area))].sort(
    (a, b) => LIBRARY_AREAS.indexOf(a) - LIBRARY_AREAS.indexOf(b)
  );
  return { genres, areas };
}
