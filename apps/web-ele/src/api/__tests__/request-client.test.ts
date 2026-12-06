import { createPinia, setActivePinia } from 'pinia';

import { beforeEach, describe, expect, it } from 'vitest';

import { KubuddyHttpError } from '../errors';
import { createRequestClient } from '../request';

/**
 * 客户端整链回归（重试 + 信封 + 归一）。
 *
 * 这里用**自定义 axios adapter** 而不是 mock 掉 axios 模块：
 * 重试的真实风险在「重发结果会不会被外层信封二次处理」，
 * 只有让请求真正穿过整条拦截器链才能暴露，单测拦截器本身测不出来。
 */

interface StubResponse {
  body?: unknown;
  status: number;
}

function queueAdapter(queue: StubResponse[]) {
  const calls: Array<{
    attempt?: number;
    method?: string;
    traceId?: string;
    url?: string;
  }> = [];

  const adapter = async (config: any) => {
    calls.push({
      attempt: config.__retryCount,
      method: config.method,
      traceId: config.__traceId,
      url: config.url,
    });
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

describe('requestClient 整链', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('503 后重试成功：拿到解包数据，且只解包一次', async () => {
    const { adapter, calls } = queueAdapter([
      { status: 503 },
      { body: { code: 200, data: { items: [1] } }, status: 200 },
    ]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'data',
      timeout: 1000,
    });

    await expect(
      client.get('/api/cluster.kubuddy.cn/v4/select-cluster'),
    ).resolves.toEqual({
      items: [1],
    });

    expect(calls).toHaveLength(2);
    // 同一次逻辑请求（含重试）共用链路 id
    expect(calls[0]?.traceId).toBe(calls[1]?.traceId);
    expect(calls[0]?.traceId).toBeTruthy();
  });

  it('重试用尽后抛归一化的 HTTP 错误（不是裸响应体）', async () => {
    const { adapter, calls } = queueAdapter([
      { status: 503 },
      { status: 503 },
      { status: 503 },
    ]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'data',
      timeout: 1000,
    });

    await expect(
      client.get('/api/cluster.kubuddy.cn/v4/select-cluster'),
    ).rejects.toBeInstanceOf(KubuddyHttpError);
    // 首发 + 两次重试
    expect(calls).toHaveLength(3);
  });

  it('post 不重试（避免重复写入）', async () => {
    const { adapter, calls } = queueAdapter([
      { status: 503 },
      { body: { code: 200, data: { id: 1 } }, status: 200 },
    ]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'data',
      timeout: 1000,
    });

    await expect(
      client.post('/api/helm.kubuddy.cn/v4/chart-repos', {}),
    ).rejects.toBeInstanceOf(KubuddyHttpError);
    expect(calls).toHaveLength(1);
  });

  it('__noRetry 可关闭单条请求的重试', async () => {
    const { adapter, calls } = queueAdapter([
      { status: 503 },
      { body: { code: 200, data: 1 }, status: 200 },
    ]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'data',
      timeout: 1000,
    });

    await expect(
      // __noRetry 不在包里 RequestClientConfig 的声明上，透传递靠结构兼容
      client.get('/api/x', { __noRetry: true } as any),
    ).rejects.toBeInstanceOf(KubuddyHttpError);
    expect(calls).toHaveLength(1);
  });

  it('原生 K8s 响应（无信封 code）原样返回', async () => {
    const { adapter } = queueAdapter([
      { body: { items: [], kind: 'NodeList' }, status: 200 },
    ]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'data',
      timeout: 1000,
    });

    await expect(client.get('/k8s-api/c1/api/v1/nodes')).resolves.toEqual({
      items: [],
      kind: 'NodeList',
    });
  });

  it('信封业务失败抛 KubuddyApiError', async () => {
    const { adapter } = queueAdapter([
      { body: { code: 500, message: '后端炸了' }, status: 200 },
    ]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'data',
      timeout: 1000,
    });

    await expect(client.get('/api/x')).rejects.toMatchObject({
      code: 500,
      message: '后端炸了',
    });
    await expect(client.get('/api/x')).rejects.toBeInstanceOf(Error);
  });

  it('responseReturn=raw 原样返回 AxiosResponse', async () => {
    const { adapter } = queueAdapter([
      { body: { code: 200, data: { v: 1 } }, status: 200 },
    ]);
    const client = createRequestClient('/', {
      adapter,
      responseReturn: 'raw',
      timeout: 1000,
    });

    const response: any = await client.get('/api/x');
    expect(response.status).toBe(200);
    expect(response.data).toEqual({ code: 200, data: { v: 1 } });
  });
});
