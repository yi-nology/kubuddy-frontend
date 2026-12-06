import { afterEach, describe, expect, it, vi } from 'vitest';

import { isUnauthorizedError, KubuddyHttpError } from '../errors';
import {
  __resetAuthRefreshState,
  notifyUnauthorized,
  setUnauthorizedHandler,
} from '../auth-refresh';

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
