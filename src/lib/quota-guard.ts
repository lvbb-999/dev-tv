/**
 * 免费版每日请求配额守护（近似计数）。
 *
 * Workers Cache API 免费、无绑定配额，且在所有边缘节点可用；这里把当日计数
 * 存在 Cache API 里，每 200 次请求才写一次，避免额外开销。
 * 计数是「每个 PoP 近似值」，用于前端提示与主动降级，不作为计费依据。
 */

export const FREE_DAILY_REQUEST_LIMIT = 100_000;
const FLUSH_EVERY = 200;
const QUOTA_KEY = 'https://libretv-quota.local/daily';
const memory = { date: '', count: 0 };

interface QuotaRecord {
  date: string;
  count: number;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function openCache(): Promise<Cache | undefined> {
  try {
    return typeof caches !== 'undefined' ? await caches.open('libretv-quota-v1') : undefined;
  } catch {
    return undefined;
  }
}

async function readRecord(): Promise<QuotaRecord> {
  const date = today();
  const store = await openCache();
  if (!store) {
    if (memory.date !== date) {
      memory.date = date;
      memory.count = 0;
    }
    return { date, count: memory.count };
  }
  try {
    const cached = await store.match(new Request(QUOTA_KEY));
    if (cached) {
      const record = (await cached.json()) as QuotaRecord;
      if (record.date === date) return record;
    }
  } catch { /* 忽略 */ }
  return { date, count: 0 };
}

async function writeRecord(record: QuotaRecord): Promise<void> {
  const store = await openCache();
  if (!store) {
    memory.date = record.date;
    memory.count = record.count;
    return;
  }
  try {
    await store.put(
      new Request(QUOTA_KEY),
      new Response(JSON.stringify(record), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    );
  } catch { /* 忽略 */ }
}

/** 在请求入口调用：计数并按需落盘。不要 await 它，避免拖慢响应。 */
export function noteRequest(): void {
  void (async () => {
    try {
      const record = await readRecord();
      record.count += 1;
      if (record.count === 1 || record.count % FLUSH_EVERY === 0) await writeRecord(record);
    } catch { /* 配额守护绝不能影响正常请求 */ }
  })();
}

export interface QuotaEstimate {
  limit: number;
  used: number | null;
  percent: number | null;
  /** 用量超过 80% 时建议前端降低探测类请求频率 */
  degraded: boolean;
}

export async function getQuotaEstimate(): Promise<QuotaEstimate> {
  try {
    const record = await readRecord();
    const percent = Math.round((record.count / FREE_DAILY_REQUEST_LIMIT) * 100);
    return {
      limit: FREE_DAILY_REQUEST_LIMIT,
      used: record.count,
      percent,
      degraded: percent >= 80,
    };
  } catch {
    return { limit: FREE_DAILY_REQUEST_LIMIT, used: null, percent: null, degraded: false };
  }
}
