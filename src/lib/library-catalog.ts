/**
 * 资源片库：内置门户源配置 + 列表字段归一化 + 筛选/排序。
 *
 * 数据源均为标准 MacCMS V10 `api.php/provide/vod` 接口。分类 ID 来自各站实际
 * 返回（猫眼/360/奇迹云沿用首页推荐用的已验证 ID）；新增站点使用 MacCMS 常见
 * 分类 ID，上线前请按 README 的「源可用性自检」核对。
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
  maoyan: {
    key: 'maoyan',
    label: '猫眼资源',
    hint: '更新快 · 评分字段完整',
    api: 'https://api.maoyanapi.top/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '正在热播', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=11' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=13' },
      { key: 'overseas', title: '海外剧', params: 'ac=videolist&t=15' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=34' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=38' },
      { key: 'drama', title: '短剧', params: 'ac=videolist&t=46' },
    ],
  },
  zy360: {
    key: 'zy360',
    label: '360资源',
    hint: '老牌大站 · 全品类',
    api: 'https://360zy.com/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '正在热播', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=6' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=13' },
      { key: 'overseas', title: '海外剧', params: 'ac=videolist&t=16' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=34' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=40' },
      { key: 'drama', title: '短剧', params: 'ac=videolist&t=46' },
    ],
  },
  qijiyun: {
    key: 'qijiyun',
    label: '奇迹云 4K',
    hint: '真 4K 精选',
    api: 'https://cmsyun2.qijiyun.vip/api.php/provide/vod',
    categories: [
      { key: 'hot', title: '精选', params: 'ac=videolist' },
      { key: 'movie', title: '4K 电影', params: 'ac=videolist&t=20' },
      { key: 'tv', title: '4K 剧集', params: 'ac=videolist&t=21' },
      { key: 'anime', title: '4K 国漫', params: 'ac=videolist&t=1' },
    ],
  },
  lizi: {
    key: 'lizi',
    label: '量子资源',
    hint: '片库量大 · 更新实时',
    api: 'https://cj.lziapi.com/api.php/provide/vod/',
    categories: [
      { key: 'hot', title: '热门', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=1' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=2' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=3' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=4' },
    ],
  },
  feifan: {
    key: 'feifan',
    label: '非凡资源',
    hint: '老牌综合站 · 简介完整',
    api: 'https://cj.ffzyapi.com/api.php/provide/vod/',
    categories: [
      { key: 'hot', title: '热门', params: 'ac=videolist' },
      { key: 'movie', title: '电影', params: 'ac=videolist&t=1' },
      { key: 'tv', title: '电视剧', params: 'ac=videolist&t=2' },
      { key: 'variety', title: '综艺', params: 'ac=videolist&t=3' },
      { key: 'anime', title: '动漫', params: 'ac=videolist&t=4' },
    ],
  },
};

export const LIBRARY_TYPE_LABELS: Record<string, string> = {
  hot: '全部',
  movie: '电影',
  tv: '电视剧',
  variety: '综艺',
  anime: '动漫',
  overseas: '海外剧',
  drama: '短剧',
};

export const LIBRARY_SORT_LABELS: Record<string, string> = {
  hot: '最热',
  new: '最新',
  score: '高分',
};

/**  genre 选项：用于 UI 展示；实际筛选基于条目归一化后的题材字段 */
export const LIBRARY_GENRES = [
  '喜剧', '爱情', '动作', '惊悚', '悬疑', '科幻', '恐怖', '都市', '家庭', '动画', '纪录片', '剧情',
];

export const LIBRARY_AREAS = ['大陆', '香港', '台湾', '日本', '韩国', '欧美', '其他'];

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
  /** 子请求预算不足时的降级标记：结果可能不完整 */
  partial: boolean;
}

/** 从 vod_class / vod_tag / type_name 中识别主要题材 */
export function normalizeGenre(...raw: unknown[]): string {
  const text = raw.map((v) => String(v || '')).join(',');
  // 按文本中出现的位置取第一个题材，避免固定列表顺序压过真实标签顺序
  let best = '';
  let bestIndex = Number.POSITIVE_INFINITY;
  for (const genre of LIBRARY_GENRES) {
    const idx = text.indexOf(genre);
    if (idx >= 0 && idx < bestIndex) {
      best = genre;
      bestIndex = idx;
    }
  }
  if (best) return best;
  // 常见同义写法
  if (/搞笑|喜剧/.test(text)) return '喜剧';
  if (/恋爱|爱情/.test(text)) return '爱情';
  if (/惊悚|恐怖/.test(text)) return '惊悚';
  if (/冒险|动作/.test(text)) return '动作';
  return '剧情';
}

/** 把 vod_area 归一化为地区大类 */
export function normalizeArea(raw: unknown): string {
  const text = String(raw || '').trim();
  if (!text || text === '未知') return '其他';
  if (/大陆|中国|内地|中国大陆/.test(text)) return '大陆';
  if (/香港|港/.test(text)) return '香港';
  if (/台湾|台/.test(text)) return '台湾';
  if (/日本|日剧/.test(text)) return '日本';
  if (/韩国|韩剧/.test(text)) return '韩国';
  if (/美国|英国|法国|德国|欧洲|加拿大|欧美|好莱坞|印度|泰国|西班牙|意大利/.test(text)) return '欧美';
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
      area: normalizeArea(item.vod_area),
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
}

export function filterAndSortLibrary(items: LibraryItem[], filter: LibraryFilter): LibraryItem[] {
  let result = items;
  if (filter.genre && filter.genre !== '全部') {
    result = result.filter((item) => item.genre === filter.genre);
  }
  if (filter.area && filter.area !== '全部') {
    result = result.filter((item) => item.area === filter.area);
  }
  switch (filter.sort) {
    case 'score':
      result = [...result].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.hits - a.hits);
      break;
    case 'new':
      result = [...result].sort((a, b) => b.addedAt - a.addedAt || Number(b.year) - Number(a.year));
      break;
    default:
      // 源站默认列表本身就是更新序；用 hits 再排会破坏最新资源的展示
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
