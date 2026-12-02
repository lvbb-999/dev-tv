/**
 * Cloudflare 边缘缓存（Cache API）封装。
 *
 * - 只在通过鉴权之后调用，因此缓存 key 不需要带会话信息：
 *   未登录请求会在 guardRequest 阶段被拦截，根本读不到缓存。
 * - 免费额度内，Cache API 不额外计费，也不占用 Workers KV 的读写配额。
 * - 非 Workers 环境（本地 Node 测试）自动退化为进程内 Map。
 */

interface CachedValue<T> {
  value: T;
  expiresAt: number;
}

const memory = new Map<string, CachedValue<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const MEMORY_MAX = 200;

async function openCache(): Promise<Cache | undefined> {
  try {
    return typeof caches !== 'undefined' ? await caches.open('libretv-edge-v1') : undefined;
  } catch {
    return undefined;
  }
}

function requestFor(key: string): Request {
  return new Request(`https://libretv-cache.local/${encodeURIComponent(key)}`);
}

export interface EdgeCacheResult<T> {
  value: T;
  hit: boolean;
  cacheControl: string;
}

/**
 * 读取缓存；未命中则调用 producer 并写入。
 * ttlSeconds 同时作为响应 Cache-Control 的 max-age。
 */
export async function withEdgeCache<T>(
  key: string,
  ttlSeconds: number,
  producer: () => Promise<T>
): Promise<EdgeCacheResult<T>> {
  const cacheControl = `public, max-age=${ttlSeconds}, stale-while-revalidate=${Math.max(60, ttlSeconds)}`;
  const store = await openCache();

  if (!store) {
    const now = Date.now();
    const hit = memory.get(key);
    if (hit && hit.expiresAt > now) return { value: hit.value as T, hit: true, cacheControl };
    let pending = inflight.get(key) as Promise<unknown> | undefined;
    if (!pending) {
      pending = producer().then((value) => {
        if (memory.size >= MEMORY_MAX) {
          const oldest = memory.keys().next().value;
          if (oldest !== undefined) memory.delete(oldest);
        }
        memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
        return value;
      });
      inflight.set(key, pending);
      pending.finally(() => inflight.delete(key)).catch(() => {});
    }
    return { value: (await pending) as T, hit: false, cacheControl };
  }

  const req = requestFor(key);
  try {
    const cached = await store.match(req);
    if (cached) {
      const value = (await cached.json()) as T;
      return { value, hit: true, cacheControl };
    }
  } catch {
    /* Cache API 异常时回落到 producer */
  }

  let pending = inflight.get(key) as Promise<unknown> | undefined;
  if (!pending) {
    pending = (async () => {
      const value = await producer();
      try {
        const res = new Response(JSON.stringify(value), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': cacheControl },
        });
        await store.put(req, res);
      } catch {
        /* 写入失败不影响本次响应 */
      }
      return value;
    })();
    inflight.set(key, pending);
    pending.finally(() => inflight.delete(key)).catch(() => {});
  }
  return { value: (await pending) as T, hit: false, cacheControl };
}

/** 主动清除某个缓存 key（源切换 / 强制刷新时使用） */
export async function deleteEdgeCache(key: string): Promise<void> {
  const store = await openCache();
  if (store) {
    try {
      await store.delete(requestFor(key));
    } catch { /* 忽略 */ }
  }
  memory.delete(key);
}
