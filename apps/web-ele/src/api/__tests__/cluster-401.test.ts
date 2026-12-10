import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setUnauthorizedHandler } from '../auth-refresh';
import { KubuddyHttpError } from '../errors';
import { createRequestClient } from '../request';

/**
 * 「一个坏集群把整个控制台踢回登录页」回归（2026-12-09 用户报障）。
 *
 * 事实（43 实测）：
 *   · k8s 列表页会探**所有集群**的 `/k8s-api/<cid>/api/v1/namespaces`；
 *   · 集群 `a34hv91r1l34` 的导入凭据已失效 ⇒ apiserver 回原生 Status 401；
 *   · 旧拦截器见 401 就 `notifyUnauthorized` ⇒ 清令牌、回登录页。
 *
 * 两种 401 必须分开：
 *   · 集群侧：`/k8s-api/` + 原生 `{kind:'Status',status:'Failure',code:401}` ⇒ **不登出**
 *   · 会话侧：KuBuddy 信封 `{code:401,message,timestamp}` ⇒ 照旧登出
 */

interface Stub {
  body?: unknown;
  status: number;
}

function queueAdapter(queue: Stub[]) {
  const calls: Array<{ url?: string }> = [];
  const adapter = async (config: any) => {
    calls.push({ url: config.url });
    const next = queue.shift();
    if (!next) throw new Error('adapter 队列已空');
    const response = {
      config,
      data: next.body ?? {},
      headers: {},
      request: {},
      status: next.status,
      statusText: '',
    };
    if (next.status >= 400) {
      const error: any = new Error(`HTTP ${next.status}`);
      error.config = config;
      error.response = response;
      throw error;
    }
    return response;
  };
  return { adapter, calls };
}

/** apiserver 的原生 401（43 上抓到的原文）。 */
const K8S_STATUS_401 = {
  kind: 'Status',
  apiVersion: 'v1',
  metadata: {},
  status: 'Failure',
  message: 'Unauthorized',
  reason: 'Unauthorized',
  code: 401,
};

/** KuBuddy 自己的会话失效信封（HTTP 401 或 200+code:401 都可能）。 */
const SESSION_401 = {
  code: 401,
  message: '您已经在其他窗口登录，当前会话被踢出',
  timestamp: '2026-12-09T19:00:00+08:00',
};

describe('集群侧 401 不得踢出会话', () => {
  let onUnauthorized: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setActivePinia(createPinia());
    const spy = vi.fn();
    onUnauthorized = spy;
    // 用一层薄包装让类型与 setUnauthorizedHandler 的签名一致（() => void | Promise<void>）。
    setUnauthorizedHandler(() => {
      spy();
    });
  });

  afterEach(() => {
    setUnauthorizedHandler(null);
  });

  it('k8s-api 上的原生 Status 401：不登出，错误照常抛给调用方', async () => {
    const { adapter } = queueAdapter([{ body: K8S_STATUS_401, status: 401 }]);
    const client = createRequestClient('/', { adapter });

    await expect(
      client.get('/k8s-api/a34hv91r1l34/api/v1/namespaces'),
    ).rejects.toMatchObject({ message: 'Unauthorized', status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('k8s-api 上的 KuBuddy 信封 401：仍按会话失效登出', async () => {
    const { adapter } = queueAdapter([{ body: SESSION_401, status: 401 }]);
    const client = createRequestClient('/', { adapter });

    await expect(
      client.get('/k8s-api/a34hv91r1l34/api/v1/namespaces'),
    ).rejects.toBeInstanceOf(KubuddyHttpError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('自家接口的信封 401：仍按会话失效登出', async () => {
    const { adapter } = queueAdapter([{ body: SESSION_401, status: 401 }]);
    const client = createRequestClient('/', { adapter });

    await expect(
      client.get('/api/login.kubuddy.cn/v4/login-get-profile'),
    ).rejects.toBeInstanceOf(KubuddyHttpError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('hTTP 200 + 原生 Status 体（apiserver 的 200 级错误体）：原样返回，不按信封拆、不登出', async () => {
    const { adapter } = queueAdapter([{ body: K8S_STATUS_401, status: 200 }]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'data',
    });

    const body: any = await client.get('/k8s-api/cid/api/v1/namespaces');
    expect(body).toEqual(K8S_STATUS_401);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
