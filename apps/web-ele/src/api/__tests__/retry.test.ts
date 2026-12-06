import type { TracedConfig } from '../middleware/trace';

import { describe, expect, it, vi } from 'vitest';

import {
  createRetryInterceptor,
  RETRY_LIMITS,
  retryDelay,
  shouldRetry,
} from '../middleware/retry';

function makeConfig(overrides: Partial<TracedConfig> = {}): TracedConfig {
  return {
    headers: {},
    method: 'get',
    url: '/api/cluster.kuboard.cn/v4/cluster-cache',
    ...overrides,
  } as TracedConfig;
}

describe('shouldRetry 边界', () => {
  const networkError = { message: 'Network Error' };

  it('只重试读请求', () => {
    expect(shouldRetry(makeConfig({ method: 'get' }), networkError, 2)).toBe(
      true,
    );
    expect(shouldRetry(makeConfig({ method: 'head' }), networkError, 2)).toBe(
      true,
    );
    for (const method of ['post', 'put', 'patch', 'delete']) {
      expect(shouldRetry(makeConfig({ method }), networkError, 2)).toBe(false);
    }
  });

  it('只重试网关级 5xx，业务级 4xx/500 不重试', () => {
    const withStatus = (status: number) => ({ response: { status } });
    expect(shouldRetry(makeConfig(), withStatus(503), 2)).toBe(true);
    expect(shouldRetry(makeConfig(), withStatus(502), 2)).toBe(true);
    expect(shouldRetry(makeConfig(), withStatus(504), 2)).toBe(true);
    for (const status of [400, 401, 403, 404, 409, 422, 429, 500]) {
      expect(shouldRetry(makeConfig(), withStatus(status), 2)).toBe(false);
    }
  });

  it('尊重取消、流式响应、显式关闭与重试上限', () => {
    expect(shouldRetry(makeConfig(), { code: 'ERR_CANCELED' }, 2)).toBe(false);
    expect(
      shouldRetry(
        makeConfig({ signal: { aborted: true } as any }),
        { message: 'x' },
        2,
      ),
    ).toBe(false);
    expect(
      shouldRetry(makeConfig({ responseType: 'stream' }), { message: 'x' }, 2),
    ).toBe(false);
    expect(
      shouldRetry(makeConfig({ __noRetry: true }), { message: 'x' }, 2),
    ).toBe(false);
    expect(
      shouldRetry(makeConfig({ __retryCount: 2 }), { message: 'x' }, 2),
    ).toBe(false);
  });

  it('没有 config 时不重试（无从重放）', () => {
    expect(shouldRetry(undefined, { message: 'x' }, 2)).toBe(false);
  });
});

describe('retryDelay', () => {
  it('指数退避且不超过上限', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(retryDelay(1, 300)).toBe(300);
    expect(retryDelay(2, 300)).toBe(600);
    expect(retryDelay(3, 300)).toBe(1200);
    expect(retryDelay(10, 300)).toBe(RETRY_LIMITS.maxDelayMs);
    vi.restoreAllMocks();
  });
});

describe('createRetryInterceptor', () => {
  it('重发沿用同一个 config（traceId 与起点不变）', async () => {
    const config = makeConfig({ __startedAt: 1, __traceId: 'kb-1' });
    const error = { config, message: 'Network Error' };
    const reissue = vi.fn().mockResolvedValue({ ok: true });
    const sleep = vi.fn().mockResolvedValue(undefined);

    const interceptor = createRetryInterceptor({ reissue, sleep });
    const result = await interceptor(error);

    expect(result).toEqual({ ok: true });
    expect(reissue).toHaveBeenCalledTimes(1);
    expect(reissue.mock.calls[0]?.[0]).toBe(config);
    expect(config.__retryCount).toBe(1);
    expect(config.__traceId).toBe('kb-1');
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('重试再次失败时继续循环，直到成功或上限', async () => {
    const config = makeConfig();
    const reissue = vi
      .fn()
      .mockRejectedValueOnce(new Error('again'))
      .mockResolvedValue({ ok: true });
    const sleep = vi.fn().mockResolvedValue(undefined);

    const interceptor = createRetryInterceptor({
      maxRetries: 2,
      reissue,
      sleep,
    });
    await expect(
      interceptor({ config, message: 'Network Error' }),
    ).resolves.toEqual({
      ok: true,
    });
    expect(reissue).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('不可重试时原样抛出，不重发', async () => {
    const config = makeConfig({ method: 'post' });
    const error = { config, message: 'Network Error' };
    const reissue = vi.fn();

    const interceptor = createRetryInterceptor({ reissue });
    await expect(interceptor(error)).rejects.toBe(error);
    expect(reissue).not.toHaveBeenCalled();
  });

  it('重试次数用尽后不再重发', async () => {
    const config = makeConfig({ __retryCount: 2 });
    const error = { config, message: 'Network Error' };
    const reissue = vi.fn();

    const interceptor = createRetryInterceptor({ reissue, maxRetries: 2 });
    await expect(interceptor(error)).rejects.toBe(error);
    expect(reissue).not.toHaveBeenCalled();
  });
});
