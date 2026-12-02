'use client';

import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';

/**
 * 首页「继续观看」：完全基于本地 IndexedDB 的观看历史，不产生任何额外的
 * Worker 请求，因此对免费版 10 万/天的配额是零成本。
 */
export function ContinueWatching() {
  const history = useLiveQuery(
    () => db.history.orderBy('timestamp').reverse().limit(8).toArray(),
    [],
    []
  );

  const entries = history.filter(
    (h) => h.duration > 0 && h.playbackPosition > 0 && h.playbackPosition < h.duration * 0.98
  );
  if (entries.length === 0) return null;

  return (
    <section className="mb-8" aria-label="继续观看">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-medium text-content">继续观看</h2>
        <span className="text-xs text-faint">仅保存在本设备</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {entries.slice(0, 4).map((h) => {
          const percent = Math.min(100, Math.round((h.playbackPosition / h.duration) * 100));
          const href = `/watch?source=${encodeURIComponent(h.sourceKey)}&id=${encodeURIComponent(h.vodId)}&index=${h.episodeIndex}&title=${encodeURIComponent(h.title)}${h.sourceUrl ? `&sourceUrl=${encodeURIComponent(h.sourceUrl)}` : ''}`;
          return (
            <Link key={h.id} href={href} className="card group overflow-hidden hover:border-accent transition-colors">
              <div className="aspect-video bg-chip relative overflow-hidden">
                {h.pic ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={h.pic}
                    alt={h.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
                  />
                ) : null}
                <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                  <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
                </div>
                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px]">
                  已看 {percent}%
                </span>
              </div>
              <div className="p-2">
                <div className="text-sm text-content truncate">{h.title}</div>
                <div className="text-[11px] text-faint truncate">
                  {h.totalEpisodes > 1 ? `第 ${h.episodeIndex + 1}/${h.totalEpisodes} 集` : '继续播放'}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
