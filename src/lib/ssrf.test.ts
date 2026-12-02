import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dns from 'node:dns/promises';
import http from 'node:http';
import {
  checkUpstreamAllowed,
  clearDnsCache,
  isBlockedByDNS,
  isPrivateIP,
  isValidProxyUrl,
  runWithSSRFProtection,
} from './ssrf';

/**
 * Workers 版本说明：
 * Workers 的 fetch 无法被 undici dispatcher 劫持，连接层拦截实现已移除。
 * 这里的防护 = 字面量校验 + resolve4/resolve6 预检（Cloudflare 自身也隔离内网）。
 */
describe('isPrivateIP', () => {
  it.each([
    ['127.0.0.1', true],
    ['10.1.2.3', true],
    ['192.168.1.1', true],
    ['172.16.0.1', true],
    ['172.31.255.255', true],
    ['172.32.0.1', false],
    ['169.254.169.254', true],
    ['100.64.0.1', true],
    ['::1', true],
    ['fe80::1', true],
    ['fd00::1', true],
    ['8.8.8.8', false],
    ['1.2.3.4', false],
    ['[::1]', true],
    ['[fe80::1]', true],
    ['[fd00::1]', true],
    ['[fc00::1]', true],
    ['[::ffff:c0a8:164]', true],
    ['::ffff:192.168.1.100', true],
    ['[::ffff:7f00:1]', true],
    ['::ffff:127.0.0.1', true],
    ['[::ffff:a9fe:a9fe]', true],
    ['[::ffff:a00:1]', true],
    ['[::ffff:808:808]', false],
    ['::ffff:8.8.8.8', false],
    ['[::ffff:c0a8:164', true],
    ['[2606:4700::1111]', false],
  ])('%s → %s', (ip, expected) => {
    expect(isPrivateIP(ip)).toBe(expected);
  });
});

describe('isValidProxyUrl', () => {
  it('放行公网 http(s)', () => {
    expect(isValidProxyUrl('https://cdn.example.com/a.m3u8')).toBe(true);
    expect(isValidProxyUrl('http://1.2.3.4/x.ts')).toBe(true);
  });

  it('拦截内网与保留地址', () => {
    expect(isValidProxyUrl('http://localhost/x')).toBe(false);
    expect(isValidProxyUrl('http://127.0.0.1/x')).toBe(false);
    expect(isValidProxyUrl('http://192.168.1.1/x')).toBe(false);
    expect(isValidProxyUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
  });

  it('拦截带方括号的 IPv6 与 IPv4-mapped 写法', () => {
    expect(isValidProxyUrl('http://[::1]:8080/x')).toBe(false);
    expect(isValidProxyUrl('http://[::ffff:192.168.1.100]:8080/list.m3u')).toBe(false);
    expect(isValidProxyUrl('http://[::ffff:127.0.0.1]/x')).toBe(false);
    expect(isValidProxyUrl('http://[fe80::1]/x')).toBe(false);
    expect(isValidProxyUrl('http://[fd00::1]/x')).toBe(false);
  });

  it('不误杀公网 IPv6', () => {
    expect(isValidProxyUrl('http://[2606:4700::1111]/x')).toBe(true);
  });

  it('拦截非 http 协议', () => {
    expect(isValidProxyUrl('file:///etc/passwd')).toBe(false);
    expect(isValidProxyUrl('ftp://x.com/a')).toBe(false);
    expect(isValidProxyUrl('not a url')).toBe(false);
  });
});

describe('DNS 预检（resolve4 / resolve6）', () => {
  beforeEach(() => {
    clearDnsCache();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    clearDnsCache();
  });

  it('解析到私网 IP 时阻断', async () => {
    vi.spyOn(dns, 'resolve4').mockResolvedValue(['10.0.0.7'] as never);
    vi.spyOn(dns, 'resolve6').mockResolvedValue([] as never);
    await expect(isBlockedByDNS('https://rebind.example/x')).resolves.toBe(true);
    await expect(checkUpstreamAllowed('https://rebind.example/x')).resolves.toEqual({
      ok: false,
      reason: '目标地址解析到私有/保留网络',
    });
  });

  it('解析到公网 IP 时放行', async () => {
    vi.spyOn(dns, 'resolve4').mockResolvedValue(['8.8.8.8'] as never);
    vi.spyOn(dns, 'resolve6').mockResolvedValue([] as never);
    await expect(isBlockedByDNS('https://public.example/x')).resolves.toBe(false);
    await expect(checkUpstreamAllowed('https://public.example/x')).resolves.toEqual({ ok: true });
  });

  it('字面量私网 IP 不需要 DNS 预检也能拦下', async () => {
    const spy = vi.spyOn(dns, 'resolve4');
    await expect(isBlockedByDNS('http://169.254.169.254/latest')).resolves.toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it('解析失败时不误报为内网地址', async () => {
    vi.spyOn(dns, 'resolve4').mockRejectedValue(new Error('ENOTFOUND'));
    vi.spyOn(dns, 'resolve6').mockRejectedValue(new Error('ENOTFOUND'));
    await expect(isBlockedByDNS('https://missing.example/x')).resolves.toBe(false);
  });
});

describe('runWithSSRFProtection', () => {
  it('保留兼容符号：在作用域内正常执行请求（Workers 无法劫持 fetch）', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('意外的地址');
    try {
      const text = await runWithSSRFProtection({ allowPrivate: true }, async () => {
        const res = await fetch(`http://127.0.0.1:${addr.port}/live.m3u8`);
        return await res.text();
      });
      expect(text).toBe('ok');
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
