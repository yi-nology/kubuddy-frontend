import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  __resetAuthRefreshState,
  maybeRefreshToken,
  notifyUnauthorized,
  setUnauthorizedHandler,
} from '../auth-refresh';
import { isUnauthorizedError, KubuddyHttpError } from '../errors';

/**
 * 把续期客户端换成"必失败"的假实现。
 *
 * 关键点：`RequestClient.request()` 在 axios reject 时会 `throw error.response.data`
 * ⇒ 这里必须抛**裸响应体**（没有 response 字段），才是真实链路的形态。
 */
vi.mock('@kubuddy/request', () => {
  class FakeRequestClient {
    public addRequestInterceptor(): void {
      // 无操作
    }

    public async post(): Promise<unknown> {
      // 故意抛**裸响应体**而不是 Error：这正是真实链路的行为
      // （RequestClient.request 在 axios reject 时 throw error.response.data）。

      // eslint-disable-next-line no-throw-literal
      throw { code: 401, message: 'token expired', timestamp: '2026-01-01' };
    }
  }
  return { RequestClient: FakeRequestClient };
});

describe('isUnauthorizedError', () => {
  it('认得归一后的 HTTP 错误', () => {
    expect(isUnauthorizedError(new KubuddyHttpError(401, {}))).toBe(true);
    expect(isUnauthorizedError(new KubuddyHttpError(403, {}))).toBe(false);
  });

  it('认得信封业务码', () => {
    expect(isUnauthorizedError({ code: 401, message: 'overdue' })).toBe(true);
    expect(isUnauthorizedError({ code: 500, message: 'boom' })).toBe(false);
  });

  it('认得续期客户端的裸响应体（真缺陷的形态）', () => {
    // 实测：RequestClient.request 在 axios reject 时 throw error.response.data
    // ⇒ 这里拿到的是 { code: 401, message, timestamp }，**没有 response 字段**。
    const bareBody = {
      code: 401,
      message: 'token expired',
      timestamp: '2026-01-01',
    };
    expect(bareBody).not.toHaveProperty('response');
    expect(isUnauthorizedError(bareBody)).toBe(true);
  });

  it('无关错误不误判', () => {
    for (const value of [
      null,
      undefined,
      'HTTP 401',
      new Error('x'),
      { code: 0 },
    ]) {
      expect(isUnauthorizedError(value)).toBe(false);
    }
  });
});

describe('maybeRefreshToken 续期失败', () => {
  afterEach(() => {
    __resetAuthRefreshState();
  });

  it('续期得到 401 裸响应体时，触发统一登出（端到端）', async () => {
    setActivePinia(createPinia());

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { useAccessStore } = await import('@kubuddy/stores');
    useAccessStore().setAccessToken('token-abc');

    let called = 0;
    setUnauthorizedHandler(() => {
      called += 1;
    });

    await maybeRefreshToken({
      url: '/api/cluster.kubuddy.cn/v4/select-cluster',
    });

    expect(called).toBe(1);
  });

  it('跳过名单里的端点不触发续期', async () => {
    setActivePinia(createPinia());
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { useAccessStore } = await import('@kubuddy/stores');
    useAccessStore().setAccessToken('token-abc');

    let called = 0;
    setUnauthorizedHandler(() => {
      called += 1;
    });

    await maybeRefreshToken({ url: '/api/login.kubuddy.cn/v4/login' });

    expect(called).toBe(0);
  });
});

describe('notifyUnauthorized', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    __resetAuthRefreshState();
  });

  it('并发 401 只执行一次登出', async () => {
    let calls = 0;
    setUnauthorizedHandler(async () => {
      calls += 1;
      await Promise.resolve();
    });

    await Promise.all(
      Array.from({ length: 8 }, (_, i) => notifyUnauthorized(`并发-${i}`)),
    );

    expect(calls).toBe(1);
  });

  it('登出结束后，新一轮令牌过期仍会再次处理', async () => {
    let calls = 0;
    setUnauthorizedHandler(() => {
      calls += 1;
    });

    await notifyUnauthorized('第一轮');
    await notifyUnauthorized('第二轮');

    expect(calls).toBe(2);
  });

  it('登出处理自身失败不向外抛', async () => {
    setUnauthorizedHandler(() => {
      throw new Error('路由跳转失败');
    });
    await expect(notifyUnauthorized('失败场景')).resolves.toBeUndefined();
  });

  it('未注册处理函数时安全返回', async () => {
    await expect(notifyUnauthorized('无 handler')).resolves.toBeUndefined();
  });
});
