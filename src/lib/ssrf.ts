import { AsyncLocalStorage } from 'node:async_hooks';
import dns from 'node:dns/promises';
import { budgetRemaining } from './request-budget';

/** 去掉 URL.hostname 对 IPv6 附加的方括号（"[::1]" → "::1"） */
function stripBrackets(host: string): string {
  return host.trim().replace(/^\[+|\]+$/g, '');
}

/**
 * IPv4-mapped / IPv4-compatible IPv6 还原为点分十进制，命中不到时返回 null。
 */
function toIPv4(ip: string): string | null {
  const v = ip.replace(/^0:0:0:0:0:/i, '::');
  const dotted = /^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(v);
  if (dotted) return dotted[1];
  const hex = /^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(v);
  if (!hex) return null;
  const n = (((parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16)) >>> 0);
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

/** 判断 IP 是否为私有/回环/链路本地/保留地址（SSRF 防护） */
export function isPrivateIP(ip: string): boolean {
  let v = stripBrackets(ip.trim());
  v = toIPv4(v) ?? v;
  if (/^(127\.|0\.0\.0\.0$|::1$|::$|fe80:|fc|fd)/i.test(v)) return true;
  if (v.startsWith('10.')) return true;
  if (v.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(v)) return true;
  if (v.startsWith('169.254.')) return true;
  if (v.startsWith('100.64.')) return true;
  if (v.startsWith('192.0.0.')) return true;
  // 压缩写法的 IPv4-mapped（::ffff:7f00:1 等）已在 toIPv4 处理；
  // 下面补上未走 :: 前缀的 IPv4-compatible 与 IPv6 链路本地变体。
  if (/^0*7f00:/i.test(v)) return true;
  return false;
}

const BLOCKED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1']);

/** URL 字面量校验：协议白名单 + 主机名/字面量 IP 黑名单 */
export function isValidProxyUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = stripBrackets(parsed.hostname);
    if (BLOCKED_HOSTNAMES.has(host)) return false;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
      if (isPrivateIP(host)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * DNS 解析结果短缓存（isolate 级）。
 *
 * Workers 上每次 DNS 解析都会消耗子请求（A + AAAA 各一次），逐跳重复解析
 * 会迅速打爆免费版 50 次/请求的预算。这里按主机名缓存 5 分钟，并限制条目数，
 * 既保留 DNS rebinding 的基本防护，又避免同一请求内重复解析。
 */
const DNS_TTL_MS = 5 * 60 * 1000;
const DNS_MAX_ENTRIES = 500;
const dnsMemo = new Map<string, { addresses: string[]; expiresAt: number }>();

/** 测试用：清空 DNS 缓存 */
export function clearDnsCache(): void {
  dnsMemo.clear();
}

/** DNS 解析后校验目标主机名是否解析到内网/保留地址 */
export async function isBlockedByDNS(urlString: string): Promise<boolean> {
  try {
    const hostname = stripBrackets(new URL(urlString).hostname);
    if (BLOCKED_HOSTNAMES.has(hostname)) return true;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
      return isPrivateIP(hostname);
    }

    const now = Date.now();
    const hit = dnsMemo.get(hostname);
    let addresses: string[];
    if (hit && now < hit.expiresAt) {
      addresses = hit.addresses;
    } else {
      // Workers 的 node:dns 通过 DoH 解析；lookup() 在部分兼容日期不可用，
      // 显式用 resolve4/resolve6 保证行为一致。
      const [v4, v6] = await Promise.all([
        dns.resolve4(hostname).catch(() => [] as string[]),
        dns.resolve6(hostname).catch(() => [] as string[]),
      ]);
      addresses = [...v4, ...v6];
      if (dnsMemo.size >= DNS_MAX_ENTRIES) {
        for (const [key, value] of dnsMemo) {
          if (now >= value.expiresAt) dnsMemo.delete(key);
        }
        if (dnsMemo.size >= DNS_MAX_ENTRIES) dnsMemo.delete(dnsMemo.keys().next().value as string);
      }
      dnsMemo.set(hostname, { addresses, expiresAt: now + DNS_TTL_MS });
    }
    // 解析为空（域名不存在）时不阻断：后续 fetch 自己会失败，
    // 这里阻断只会把「域名失效」误报成「内网地址」。
    return addresses.some((address) => isPrivateIP(address));
  } catch {
    // 解析失败不阻断——但绝不能因此放行字面量内网地址（那已在 isValidProxyUrl 处理）。
    return false;
  }
}

export type UpstreamVerdict = { ok: true } | { ok: false; reason: string };

/** 出网请求的统一校验入口：字面量校验 + DNS 解析校验 */
export async function checkUpstreamAllowed(urlString: string): Promise<UpstreamVerdict> {
  const remaining = budgetRemaining();
  if (remaining !== null && remaining < 3) {
    return { ok: false, reason: '本请求子请求预算不足，已拒绝新的出网校验' };
  }
  if (!isValidProxyUrl(urlString)) {
    return { ok: false, reason: '目标地址不在允许范围内（仅支持公网 http/https）' };
  }
  if (await isBlockedByDNS(urlString)) {
    return { ok: false, reason: '目标地址解析到私有/保留网络' };
  }
  return { ok: true };
}

/** 直播场景是否放行内网地址（自建 IPTV）；由部署者显式开启 */
export function allowLivePrivate(): boolean {
  return process.env.LIVE_ALLOW_PRIVATE === '1';
}

/** 直播地址专用校验 */
export async function checkLiveUrlAllowed(urlString: string): Promise<UpstreamVerdict> {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: '直播地址仅支持 http/https 协议' };
    }
  } catch {
    return { ok: false, reason: '无效的直播地址' };
  }
  if (allowLivePrivate()) return { ok: true };
  return checkUpstreamAllowed(urlString);
}

export interface SSRFProtectionContext {
  active: boolean;
  allowPrivate?: boolean;
}

const ssrfStorage = new AsyncLocalStorage<SSRFProtectionContext>();

/**
 * 兼容保留符号。
 *
 * Workers 的 fetch 无法被 dispatcher 劫持，旧的 undici Agent/连接层拦截已移除；
 * 真正的防护是上面的字面量校验 + DNS 预检（以及 Cloudflare 自身的出口隔离）。
 */
export function createSSRFAgent(_options: { allowPrivate?: boolean } = {}): unknown {
  void _options;
  return undefined;
}

export function installFetchSSRFProtection(): void {}

export const installConnectionSSRFProtection = installFetchSSRFProtection;

/**
 * 在受校验的作用域中直接执行原生 fetch 请求。
 * 保留 ALS 上下文供未来接入自定义传输层，当前不拦截 fetch。
 */
export function runWithSSRFProtection<T>(
  options: { allowPrivate?: boolean } = {},
  fn: () => Promise<T>
): Promise<T> {
  return ssrfStorage.run({ active: true, allowPrivate: options.allowPrivate }, fn);
}
