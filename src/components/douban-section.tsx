'use client';

import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { DoubanItem } from '@/lib/types';
import { DoubanCard } from './video-card';
import { SmartImage } from './smart-image';
import type { PortalItem, PortalSection } from '@/app/api/portal/route';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const TOP_NAV_TABS = [
  { key: 'all', label: '全部频道' },
  { key: 'hot', label: '正在热播' },
  { key: 'latest', label: '最新上架' },
  { key: 'movie', label: '电影' },
  { key: 'tv', label: '电视剧' },
  { key: 'variety', label: '综艺' },
  { key: 'anime', label: '动漫' },
  { key: 'drama', label: '爽文短剧' },
  { key: 'rank', label: '热度排行' },
];

/** 首页推荐区：默认渲染为 TVFans 门户聚合样式，支持切换多组固定源及 Bangumi / 影视榜单 */
export function RecommendSection({ onPick }: { onPick: (title: string) => void }) {
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const recommendSource = useAppStore((s) => s.recommendSource);

  if (!doubanEnabled) return null;
  if (recommendSource === 'bangumi') return <BangumiView onPick={onPick} />;
  if (recommendSource === 'hot-list') return <HotListView onPick={onPick} />;
  return <PortalHomeView onPick={onPick} sourceKey={recommendSource} />;
}

/** 仿 Destiny TV (tvfans.top) 门户聚合首页 */
function PortalHomeView({ onPick, sourceKey }: { onPick: (title: string) => void; sourceKey: string }) {
  const [heroIndex, setHeroIndex] = useState(0);
  const [activeNav, setActiveNav] = useState('all');
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);

  const activeKey = sourceKey === 'douban' ? 'portal1' : sourceKey;

  useEffect(() => {
    setActiveNav('all');
    setHeroIndex(0);
  }, [activeKey]);

  const homeQuery = useQuery<{ sections: PortalSection[]; error?: string }>({
    queryKey: ['portal-home-batched', activeKey],
    queryFn: async ({ signal }) => {
      const batches = ['hot,movie', 'tv,overseas', 'variety,anime,drama'];
      const allSections: PortalSection[] = [];
      let lastError = '';

      for (const keys of batches) {
        const res = await fetch(
          `/api/portal?source=${encodeURIComponent(activeKey)}&keys=${keys}`,
          { signal }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { sections?: PortalSection[]; error?: string };
        if (Array.isArray(data.sections) && data.sections.length > 0) {
          allSections.push(...data.sections);
        } else if (data.error) {
          lastError = data.error;
        }
      }

      return {
        sections: allSections,
        error: allSections.length === 0 ? lastError || '门户数据加载失败' : undefined,
      };
    },
    staleTime: 1000 * 60 * 30,
  });

  const isSingleCategory = activeNav !== 'all' && activeNav !== 'rank';
  const categoryQuery = useInfiniteQuery<{ section: PortalSection | null; error?: string }>({
    queryKey: ['portal-category-page', activeKey, activeNav],
    enabled: isSingleCategory,
    initialPageParam: 1,
    queryFn: async ({ pageParam, signal }) => {
      const res = await fetch(
        `/api/portal?source=${encodeURIComponent(activeKey)}&cat=${encodeURIComponent(activeNav)}&pg=${pageParam}`,
        { signal }
      );
      if (!res.ok) throw new Error('分类数据加载失败');
      return res.json();
    },
    getNextPageParam: (lastPage) => {
      const sec = lastPage.section;
      if (!sec || !sec.page || !sec.pageCount) return undefined;
      return sec.page < sec.pageCount ? sec.page + 1 : undefined;
    },
    staleTime: 1000 * 60 * 30,
  });

  const sections = homeQuery.data?.sections ?? [];
  const heroItems = sections[0]?.items.slice(0, 5) ?? [];

  useEffect(() => {
    if (heroItems.length <= 1) return;
    const timer = setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroItems.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [heroItems.length]);

  if (homeQuery.isLoading) {
    return (
      <div className="space-y-8 animate-pulse">
        <div className="w-full h-64 sm:h-80 rounded-2xl bg-chip" />
        <GridSkeleton />
      </div>
    );
  }

  if (homeQuery.isError || (homeQuery.data?.error && sections.length === 0)) {
    return (
      <div className="text-center text-sm text-muted py-10 space-y-2 bg-chip/50 rounded-2xl p-6">
        <p className="font-medium text-content">
          {homeQuery.data?.error || '门户推荐内容加载失败'}
        </p>
        <p className="text-xs text-faint">
          请确认接口连通性，或点击右上角「设置 → 偏好设置 → 首页与内容」切换其他首页源
        </p>
        <button className="btn-ghost btn-sm mt-2" onClick={() => void homeQuery.refetch()}>
          重新加载
        </button>
      </div>
    );
  }

  const currentHero = heroItems[heroIndex];
  const top10Items = sections[0]?.items.slice(0, 12) ?? [];

  const categoryPages = categoryQuery.data?.pages ?? [];
  const categoryMeta = categoryPages.at(0)?.section;
  const categoryItems: PortalItem[] = categoryPages.flatMap((p) => p.section?.items ?? []);

  return (
    <section aria-label="门户影视推荐" className="space-y-8">
      {/* 顶部完整频道导航栏（适配手机横向丝滑滑动并隐藏滚动条） */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        {TOP_NAV_TABS.map((tab) => (
          <ChipButton
            key={tab.key}
            active={activeNav === tab.key}
            onClick={() => setActiveNav(tab.key)}
          >
            {tab.label}
          </ChipButton>
        ))}
      </div>

      {/* 顶部 Hero 精选轮播图 */}
      {activeNav === 'all' && currentHero && (
        <div className="relative w-full h-64 sm:h-80 md:h-96 rounded-2xl overflow-hidden bg-chip border border-white/10 group">
          {currentHero.poster && (
            <SmartImage
              url={currentHero.poster}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt={currentHero.title}
              className="absolute inset-0 w-full h-full object-cover opacity-35 blur-md scale-105 transition-all duration-700"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/70 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent" />

          <div className="relative z-10 h-full flex items-center justify-between p-5 sm:p-8 md:p-10 gap-6">
            <div className="max-w-xl space-y-2.5 sm:space-y-3.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="px-2.5 py-0.5 rounded-full bg-accent text-on-accent font-medium">
                  编辑精选
                </span>
                <span className="text-zinc-300">
                  {currentHero.year} · {currentHero.area}
                </span>
                {currentHero.remarks && (
                  <span className="px-2 py-0.5 rounded bg-white/10 text-zinc-200">
                    {currentHero.remarks}
                  </span>
                )}
              </div>

              <h2
                onClick={() => onPick(currentHero.title)}
                className="text-xl sm:text-3xl md:text-4xl font-bold text-white cursor-pointer hover:opacity-80 transition-opacity line-clamp-1"
              >
                {currentHero.title}
              </h2>

              <p className="text-xs sm:text-sm text-zinc-300 line-clamp-2 md:line-clamp-3 leading-relaxed">
                {currentHero.blurb}
              </p>

              <div className="pt-1">
                <button
                  onClick={() => onPick(currentHero.title)}
                  className="px-5 py-2 rounded-xl bg-accent text-on-accent font-semibold text-xs sm:text-sm transition-transform active:scale-95 cursor-pointer shadow-lg"
                >
                  ▶ 立即观看
                </button>
              </div>
            </div>

            {currentHero.poster && (
              <div
                onClick={() => onPick(currentHero.title)}
                className="hidden sm:block shrink-0 w-36 md:w-44 aspect-[2/3] rounded-xl overflow-hidden shadow-2xl border border-white/15 cursor-pointer group-hover:scale-[1.02] transition-transform bg-chip"
              >
                <SmartImage
                  url={currentHero.poster}
                  mode={imageProxyMode}
                  customProxy={customImageProxy}
                  alt={currentHero.title}
                  className="w-full h-full object-cover"
                />
              </div>
            )}
          </div>

          <div className="absolute bottom-3.5 right-5 z-20 flex items-center gap-1.5">
            {heroItems.map((item, idx) => (
              <button
                key={item.id}
                onClick={() => setHeroIndex(idx)}
                aria-label={`切换到 ${item.title}`}
                className={cn(
                  'h-1.5 rounded-full transition-all cursor-pointer',
                  idx === heroIndex ? 'w-6 bg-accent' : 'w-1.5 bg-white/40 hover:bg-white/70'
                )}
              />
            ))}
          </div>
        </div>
      )}

      {/* 门户公告条 */}
      {activeNav === 'all' && (
        <div className="px-4 py-2 rounded-xl bg-chip/70 text-xs text-muted flex items-center justify-between">
          <span>点击任意影片卡片即可自动搜索全网线路极速播放 · 海报已启用防盗链智能代理</span>
          <span className="hidden sm:inline text-faint">Portal</span>
        </div>
      )}
      {/* 1. 热度排行视图（首页展示 Top 6 视觉大数字榜；点击顶部「热度排行」展示完整 Top 12 豪华榜单） */}
      {(activeNav === 'all' || activeNav === 'rank') && top10Items.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-baseline gap-2.5">
              <span className="text-xs font-extrabold uppercase tracking-widest text-accent">
                TOP RANKING
              </span>
              <h3 className="text-lg sm:text-xl font-bold text-content">
                {activeNav === 'rank' ? '全网热度总榜' : '热度排行'}
              </h3>
            </div>
            {activeNav === 'all' ? (
              <button
                onClick={() => setActiveNav('rank')}
                className="text-xs text-muted hover:text-accent transition-colors cursor-pointer"
              >
                完整榜单 &gt;
              </button>
            ) : (
              <button
                onClick={() => setActiveNav('all')}
                className="btn-ghost btn-sm text-xs"
              >
                ← 返回门户首页
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
            {(activeNav === 'rank' ? top10Items : top10Items.slice(0, 6)).map((item, index) => (
              <div
                key={`rank-${item.id}`}
                onClick={() => onPick(item.title)}
                className="group relative flex items-end p-2.5 rounded-2xl bg-gradient-to-br from-chip/90 to-chip/40 border border-white/5 hover:border-accent/40 cursor-pointer transition-all duration-300 hover:-translate-y-1 shadow-sm"
              >
                <span
                  className={cn(
                    'text-5xl sm:text-6xl font-black italic leading-none select-none pr-2 transition-transform duration-300 group-hover:scale-110',
                    index === 0
                      ? 'text-transparent bg-clip-text bg-gradient-to-b from-amber-300 to-amber-600'
                      : index === 1
                      ? 'text-transparent bg-clip-text bg-gradient-to-b from-zinc-200 to-zinc-500'
                      : index === 2
                      ? 'text-transparent bg-clip-text bg-gradient-to-b from-orange-300 to-amber-800'
                      : 'text-content/20'
                  )}
                >
                  {index + 1}
                </span>

                <div className="relative flex-1 aspect-[2/3] rounded-xl overflow-hidden bg-chip shadow-md">
                  <PosterImage
                    url={item.poster}
                    title={item.title}
                    mode={imageProxyMode}
                    customProxy={customImageProxy}
                  />
                  <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/95 via-black/70 to-transparent">
                    <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                    <p className="text-[10px] text-zinc-300 truncate">{item.remarks}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. 单频道「查看全部」分页片库视图 */}
      {isSingleCategory && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line">
            <div className="flex items-baseline gap-2.5">
              <span className="text-xs font-extrabold uppercase tracking-widest text-accent">
                {categoryMeta?.enTitle || 'CHANNEL'}
              </span>
              <h3 className="text-lg sm:text-xl font-bold text-content">
                {categoryMeta?.title || TOP_NAV_TABS.find((t) => t.key === activeNav)?.label}
              </h3>
              {categoryMeta?.total ? (
                <span className="text-xs text-faint">共 {categoryMeta.total} 部影片</span>
              ) : null}
            </div>
            <button onClick={() => setActiveNav('all')} className="btn-ghost btn-sm text-xs">
              ← 返回门户首页
            </button>
          </div>

          {categoryQuery.isLoading ? (
            <GridSkeleton />
          ) : categoryItems.length === 0 ? (
            <div className="text-center py-12 text-sm text-muted bg-chip/40 rounded-2xl">
              当前源暂未收录该频道内容，可尝试在设置中切换其他首页源
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3.5">
                {categoryItems.map((item, idx) => (
                  <PortalMovieCard
                    key={`cat-${activeNav}-${item.id}-${idx}`}
                    item={item}
                    onPick={onPick}
                    imageProxyMode={imageProxyMode}
                    customImageProxy={customImageProxy}
                  />
                ))}
              </div>

              <div className="pt-4 flex flex-col items-center gap-2">
                {categoryQuery.hasNextPage ? (
                  <button
                    onClick={() => void categoryQuery.fetchNextPage()}
                    disabled={categoryQuery.isFetchingNextPage}
                    className="px-6 py-2.5 rounded-full bg-accent text-on-accent text-xs sm:text-sm font-semibold shadow-md hover:opacity-90 disabled:opacity-50 transition-all cursor-pointer"
                  >
                    {categoryQuery.isFetchingNextPage
                      ? '正在加载下一页…'
                      : `加载更多（第 ${categoryPages.length} / ${categoryMeta?.pageCount ?? '?'} 页）`}
                  </button>
                ) : (
                  <span className="text-xs text-faint">已全部加载完毕</span>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* 3. 首页「全部频道」分栏展示区 */}
      {activeNav === 'all' &&
        sections.map((section) => (
          <div key={section.key} className="space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-baseline gap-2.5">
                <span className="text-xs font-extrabold uppercase tracking-widest text-accent">
                  {section.enTitle}
                </span>
                <h3 className="text-base sm:text-lg font-bold text-content">{section.title}</h3>
              </div>
              <button
                onClick={() => setActiveNav(section.key)}
                className="px-2.5 py-1 rounded-full bg-chip hover:bg-hover text-xs text-muted hover:text-content transition-colors cursor-pointer"
              >
                查看全部 &gt;
              </button>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3.5">
              {section.items.map((item) => (
                <PortalMovieCard
                  key={`${section.key}-${item.id}`}
                  item={item}
                  onPick={onPick}
                  imageProxyMode={imageProxyMode}
                  customImageProxy={customImageProxy}
                />
              ))}
            </div>
          </div>
        ))}
    </section>
  );
}
/** 现代流媒体海报卡片（带悬浮播放动效 + SmartImage防盗链代理） */
function PortalMovieCard({
  item,
  onPick,
  imageProxyMode,
  customImageProxy,
}: {
  item: PortalItem;
  onPick: (title: string) => void;
  imageProxyMode: 'direct' | 'proxy' | 'custom';
  customImageProxy: string;
}) {
  return (
    <div
      onClick={() => onPick(item.title)}
      className="group cursor-pointer space-y-1.5"
    >
      <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-chip border border-white/5 shadow-sm group-hover:shadow-lg group-hover:border-accent/40 transition-all duration-300">
        <PosterImage
          url={item.poster}
          title={item.title}
          mode={imageProxyMode}
          customProxy={customImageProxy}
        />

        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
          <span className="w-10 h-10 rounded-full bg-accent text-on-accent flex items-center justify-center shadow-lg transform scale-75 group-hover:scale-100 transition-transform duration-200 text-sm font-bold">
            ▶
          </span>
        </div>

        {item.rate && (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/75 backdrop-blur-sm text-amber-400 text-[10px] font-bold">
            ★ {item.rate}
          </span>
        )}

        <div className="absolute inset-x-0 bottom-0 pt-6 pb-1.5 px-2 bg-gradient-to-t from-black/90 via-black/50 to-transparent">
          <span className="block text-[11px] text-white/95 truncate font-medium">
            {item.remarks}
          </span>
        </div>
      </div>

      <div className="px-0.5">
        <h4 className="text-xs sm:text-sm font-medium text-content truncate group-hover:text-accent transition-colors">
          {item.title}
        </h4>
        <p className="text-[11px] text-faint truncate">
          {item.year} · {item.area}
        </p>
      </div>
    </div>
  );
}

/** 防盗链智能海报组件（内置失败降级艺术字占位，杜绝裂图图标） */
function PosterImage({
  url,
  title,
  mode,
  customProxy,
}: {
  url: string;
  title: string;
  mode: 'direct' | 'proxy' | 'custom';
  customProxy: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-chip to-surface-raised p-3 text-center select-none">
        <span className="text-xl font-black text-accent/40 mb-1">
          {title.slice(0, 1)}
        </span>
        <span className="text-[11px] text-faint line-clamp-2 leading-tight">
          {title}
        </span>
      </div>
    );
  }

  return (
    <SmartImage
      url={url}
      mode={mode}
      customProxy={customProxy}
      alt={title}
      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
      onExhausted={() => setFailed(true)}
    />
  );
}

/** Bangumi 每日放送：保留原有功能 */
function BangumiView({ onPick }: { onPick: (title: string) => void }) {
  const [weekday, setWeekday] = useState<number | 'all'>('all');

  const query = useQuery({
    queryKey: ['bangumi-calendar'],
    queryFn: ({ signal }) => api.bangumiCalendar(signal),
  });

  let items: DoubanItem[] = [];
  if (query.data) {
    items =
      weekday === 'all'
        ? query.data.days.flatMap((d) => d.items)
        : (query.data.days.find((d) => d.weekday === weekday)?.items ?? []);
  }

  return (
    <section aria-label="新番放送推荐">
      <div className="flex flex-wrap gap-1.5 mb-4">
        <ChipButton active={weekday === 'all'} onClick={() => setWeekday('all')}>
          全部
        </ChipButton>
        {WEEKDAYS.map((name, i) => (
          <ChipButton key={name} active={weekday === i + 1} onClick={() => setWeekday(i + 1)}>
            {name}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败，可稍后重试或在设置中关闭</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </section>
  );
}

const HOT_LISTS = [
  { id: 'douban_movie_weekly', label: '电影周榜' },
  { id: 'douban_tv_chinese', label: '国产剧周榜' },
  { id: 'douban_tv_global', label: '海外剧周榜' },
  { id: 'douban_show_chinese', label: '国内综艺' },
  { id: 'douban_show_global', label: '海外综艺' },
  { id: 'baidu_teleplay', label: '百度热播剧' },
];

/** 影视热榜：保留原有功能 */
function HotListView({ onPick }: { onPick: (title: string) => void }) {
  const [listId, setListId] = useState(HOT_LISTS[0].id);

  const query = useQuery({
    queryKey: ['hot-list', listId],
    queryFn: ({ signal }) => api.hotList(listId, signal),
  });

  const items = query.data?.items ?? [];

  return (
    <section aria-label="影视榜单推荐">
      <div className="flex flex-wrap gap-1.5 mb-4">
        {HOT_LISTS.map((l) => (
          <ChipButton key={l.id} active={listId === l.id} onClick={() => setListId(l.id)}>
            {l.label}
          </ChipButton>
        ))}
      </div>

      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败，可稍后重试或在设置中关闭</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </div>
      )}
    </section>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3.5">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i}>
          <div className="aspect-[2/3] rounded-xl bg-chip animate-pulse" />
          <div className="h-3 mt-2 rounded bg-chip animate-pulse" />
        </div>
      ))}
    </div>
  );
}

function ChipButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      className={cn(
        'px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap transition-all cursor-pointer',
        active ? 'bg-accent text-on-accent font-semibold shadow-sm' : 'bg-chip text-muted hover:text-content hover:bg-hover'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
