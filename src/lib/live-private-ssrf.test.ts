import { afterEach, describe, expect, it } from 'vitest';
import { checkLiveUrlAllowed } from './ssrf';

/**
 * Workers 版本：直播侧的 `LIVE_ALLOW_PRIVATE=1` 决定「是否使用公网口径校验」。
 * 连接层拦截由 Cloudflare 平台与字面量校验负责，不再依赖本地 undici dispatcher。
 */
describe('直播地址 SSRF 口径', () => {
  afterEach(() => {
    delete process.env.LIVE_ALLOW_PRIVATE;
  });

  it('默认拒绝字面量内网直播地址', async () => {
    await expect(checkLiveUrlAllowed('http://127.0.0.1:8080/live.m3u8')).resolves.toEqual({
      ok: false,
      reason: '目标地址不在允许范围内（仅支持公网 http/https）',
    });
    await expect(checkLiveUrlAllowed('http://192.168.1.10/live.m3u8')).resolves.toEqual({
      ok: false,
      reason: '目标地址不在允许范围内（仅支持公网 http/https）',
    });
  });

  it('LIVE_ALLOW_PRIVATE=1 时放行内网自建 IPTV', async () => {
    process.env.LIVE_ALLOW_PRIVATE = '1';
    await expect(checkLiveUrlAllowed('http://192.168.1.10/live.m3u8')).resolves.toEqual({ ok: true });
  });

  it('非 http(s) 协议始终拒绝', async () => {
    process.env.LIVE_ALLOW_PRIVATE = '1';
    await expect(checkLiveUrlAllowed('file:///etc/passwd')).resolves.toEqual({
      ok: false,
      reason: '直播地址仅支持 http/https 协议',
    });
  });

  it('无效地址始终拒绝', async () => {
    await expect(checkLiveUrlAllowed('not a url')).resolves.toEqual({
      ok: false,
      reason: '无效的直播地址',
    });
  });
});
