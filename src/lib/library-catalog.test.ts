import { describe, expect, it } from 'vitest';
import {
  LIBRARY_SOURCES,
  filterAndSortLibrary,
  libraryFacets,
  mapLibraryItems,
  normalizeArea,
  normalizeGenre,
} from './library-catalog';

const source = LIBRARY_SOURCES.maoyan;

const raw = [
  {
    vod_id: 1,
    vod_name: '高分喜剧',
    vod_pic: 'https://example.com/a.jpg',
    vod_score: '9.2',
    vod_year: '2025',
    vod_area: '美国 / 英国',
    vod_class: '喜剧',
    vod_remarks: '正片',
    vod_hits: 100,
    vod_time_add: 1700000000,
  },
  {
    vod_id: 2,
    vod_name: '新剧',
    vod_pic: '',
    vod_score: '0.0',
    vod_douban_score: '8.1',
    vod_year: '2026',
    vod_area: '中国大陆',
    vod_tag: '都市,爱情',
    vod_remarks: '更新至12集',
    vod_hits: 999,
    vod_time_add: 1800000000,
  },
  {
    vod_id: 3,
    vod_name: '日剧',
    vod_pic: '',
    vod_year: '2024',
    vod_area: '日本',
    type_name: '剧情',
    vod_time_add: 1750000000,
  },
];

describe('library-catalog', () => {
  it('归一化题材与地区', () => {
    expect(normalizeGenre('喜剧', '', '')).toBe('喜剧');
    expect(normalizeGenre('', '都市,爱情', '')).toBe('都市');
    expect(normalizeGenre('', '', '动作片')).toBe('动作');
    expect(normalizeGenre('', '', '剧情片')).toBe('剧情');
    expect(normalizeGenre('', '', '')).toBe('其他'); // 不再兜底为剧情
    expect(normalizeArea('中国大陆')).toBe('大陆');
    expect(normalizeArea('美国 / 英国')).toBe('欧美');
    expect(normalizeArea('日本')).toBe('日本');
    expect(normalizeArea('')).toBe('其他');
    // 从 type_name 推断地区（源常缺 vod_area）
    expect(normalizeArea('', '国产剧')).toBe('大陆');
    expect(normalizeArea('', '台湾剧')).toBe('台湾');
    expect(normalizeArea('', '日韩动漫')).toBe('日本');
  });

  it('映射上游字段并回退豆瓣评分', () => {
    const items = mapLibraryItems(raw, source);
    expect(items).toHaveLength(3);
    expect(items[0].score).toBe(9.2);
    expect(items[0].area).toBe('欧美');
    expect(items[1].score).toBe(8.1);
    expect(items[1].area).toBe('大陆');
    expect(items[2].score).toBeNull();
  });

  it('按题材/地区筛选', () => {
    const items = mapLibraryItems(raw, source);
    expect(filterAndSortLibrary(items, { genre: '喜剧' }).map((i) => i.id)).toEqual(['1']);
    expect(filterAndSortLibrary(items, { area: '大陆' }).map((i) => i.id)).toEqual(['2']);
  });

  it('按高分与最新排序', () => {
    const items = mapLibraryItems(raw, source);
    expect(filterAndSortLibrary(items, { sort: 'score' }).map((i) => i.id)).toEqual(['1', '2', '3']);
    expect(filterAndSortLibrary(items, { sort: 'new' }).map((i) => i.id)).toEqual(['2', '3', '1']);
  });

  it('生成可展示的筛选项', () => {
    const facets = libraryFacets(mapLibraryItems(raw, source));
    expect(facets.genres).toContain('喜剧');
    expect(facets.areas).toEqual(['大陆', '日本', '欧美']);
  });
});
