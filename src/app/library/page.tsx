'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';
import { EmptyState } from '@/components/states';
import { api } from '@/lib/client-api';
import { cn } from '@/lib/utils';
import {
  LIBRARY_AREAS,
  LIBRARY_GENRES,
  LIBRARY_SOURCES,
  LIBRARY_SORT_LABELS,
  LIBRARY_TYPE_LABELS,
  type LibraryItem,
} from '@/lib/library-catalog';

/** 资源片库：URL 驱动筛选，链接可分享、可用浏览器前进后退 */
export default function LibraryPage() {
  return (
    <Suspense>
      <LibraryContent />
    </Suspense>
  );
}

function LibraryContent() {
  const router = useRouter();
  const sp = useSearchParams();
  const source = sp.get('source') || 'maoyan';
  const type = sp.get('type') || 'hot';
  const genre = sp.get('genre') || '全部';
  const area = sp.get('area') || '全部';
  const sort = sp.get('sort') || 'hot';
  const pg = Math.max(1, parseInt(sp.get('pg') || '1', 10) || 1);

  const [items, setItems] = useState<LibraryItem[]>([]);
  const [facets, setFacets] = useState<{ genres: string[]; areas: string[] }>({ genres: [], areas: [] });
  const [total, setTotal] = useState(0);

  const query = useQuery({
    queryKey: ['library', source, type, genre, area, sort, pg],
    queryFn: ({ signal }) =>
      api.library({ source, type, genre, area, sort, pg }, signal),
    staleTime: 30 * 60 * 1000,
  });

  useEffect(() => {
    if (!query.data) return;
    if (pg === 1) setItems(query.data.items);
    else setItems((prev) => {
      const seen = new Set(prev.map((i) => `${i.sourceKey}:${i.id}`));
      return [...prev, ...query.data!.items.filter((i) => !seen.has(`${i.sourceKey}:${i.id}`))];
    });
    setFacets(query.data.facets);
    setTotal(query.data.total);
  }, [query.data, pg]);

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === '全部' || value === 'hot') next.delete(key);
      else next.set(key, value);
    }
    if (!('pg' in patch)) next.delete('pg');
    router.push(`/library?${next.toString()}`, { scroll: false });
    setItems([]);
  };

  const sourceConfig = LIBRARY_SOURCES[source] || LIBRARY_SOURCES.maoyan;
  const categories = sourceConfig.categories;
  const genreOptions = useMemo(
    () => [...new Set(['全部', ...facets.genres, ...LIBRARY_GENRES])].slice(0, 16),
    [facets.genres]
  );
  const areaOptions = useMemo(
    () => [...new Set(['全部', ...facets.areas, ...LIBRARY_AREAS])],
    [facets.areas]
  );

  const loading = query.isFetching && items.length === 0;

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-6">
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold text-content">资源片库</h1>
          <p className="mt-1 text-sm text-muted">
            按类型、题材、地区挑片；数据来自内置门户源，筛选结果在边缘缓存 30 分钟。
          </p>
        </div>

        {/* 源 + 排序 */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <select
            aria-label="选择片库"
            className="input h-9 w-auto text-sm"
            value={source}
            onChange={(e) => update({ source: e.target.value })}
          >
            {Object.values(LIBRARY_SOURCES).map((s) => (
              <option key={s.key} value={s.key}>
                {s.label} · {s.hint}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1 ml-auto">
            {Object.entries(LIBRARY_SORT_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={cn('btn btn-sm', sort === key ? 'btn-primary' : 'btn-ghost')}
                onClick={() => update({ sort: key })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 类型 */}
        <FilterRow label="类型">
          <Chip active={type === 'hot'} onClick={() => update({ type: 'hot' })}>全部</Chip>
          {categories.filter((c) => c.key !== 'hot').map((c) => (
            <Chip key={c.key} active={type === c.key} onClick={() => update({ type: c.key })}>
              {LIBRARY_TYPE_LABELS[c.key] || c.title}
            </Chip>
          ))}
        </FilterRow>

        {/* 题材 */}
        <FilterRow label="题材">
          {genreOptions.map((g) => (
            <Chip key={g} active={genre === g} onClick={() => update({ genre: g })}>{g}</Chip>
          ))}
        </FilterRow>

        {/* 地区 */}
        <FilterRow label="地区">
          {areaOptions.map((a) => (
            <Chip key={a} active={area === a} onClick={() => update({ area: a })}>{a}</Chip>
          ))}
        </FilterRow>

        <div className="flex items-center justify-between mt-5 mb-3">
          <h2 className="text-sm text-muted">
            {sourceConfig.label} · {LIBRARY_TYPE_LABELS[type] || categories.find((c) => c.key === type)?.title || '全部'}
            {total > 0 && <span className="text-faint">（约 {total} 部）</span>}
            {query.data?.partial && <span className="text-warning"> · 部分数据源响应较慢，结果可能不完整</span>}
          </h2>
          {query.isFetching && !loading && <span className="text-xs text-faint">加载中…</span>}
        </div>

        {query.isError ? (
          <EmptyState
            icon="alert"
            title="片库加载失败"
            description={query.error instanceof Error ? query.error.message : '请稍后重试'}
          />
        ) : loading ? (
          <LibrarySkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            icon="search"
            title="没有符合条件的影片"
            description="试试放宽题材或地区筛选，或切换其他片库"
          />
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {items.map((item) => (
                <LibraryCard
                  key={`${item.sourceKey}:${item.id}`}
                  item={item}
                  onClick={() => router.push(`/?s=${encodeURIComponent(item.title)}`)}
                />
              ))}
            </div>
            {pg < (query.data?.pageCount ?? 1) && (
              <div className="flex justify-center mt-6">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={query.isFetching}
                  onClick={() => update({ pg: String(pg + 1) })}
                >
                  加载更多（第 {pg + 1} 页）
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 mb-2">
      <span className="shrink-0 w-10 pt-1.5 text-xs text-faint">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({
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
      type="button"
      onClick={onClick}
      className={cn(
        'px-2.5 py-1 text-xs rounded-full border transition-colors',
        active
          ? 'border-accent bg-accent/10 text-accent'
          : 'border-line text-muted hover:text-content hover:bg-hover'
      )}
    >
      {children}
    </button>
  );
}

function LibraryCard({ item, onClick }: { item: LibraryItem; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card text-left overflow-hidden group hover:border-accent transition-colors"
    >
      <div className="aspect-[2/3] bg-chip overflow-hidden relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.poster}
          alt={item.title}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
          }}
        />
        {item.score !== null && (
          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-yellow-300 text-xs font-medium">
            {item.score.toFixed(1)}
          </span>
        )}
        {item.remarks && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] max-w-[85%] truncate">
            {item.remarks}
          </span>
        )}
      </div>
      <div className="p-2">
        <div className="text-sm text-content truncate" title={item.title}>{item.title}</div>
        <div className="mt-0.5 text-[11px] text-faint truncate">
          {[item.year, item.area, item.genre].filter(Boolean).join(' · ')}
        </div>
      </div>
    </button>
  );
}

function LibrarySkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="card overflow-hidden animate-pulse">
          <div className="aspect-[2/3] bg-chip" />
          <div className="p-2 space-y-1.5">
            <div className="h-3 w-3/4 rounded bg-chip" />
            <div className="h-2.5 w-1/2 rounded bg-chip" />
          </div>
        </div>
      ))}
    </div>
  );
}
