import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { requestClient } from '#/api/request';
import {
  releaseOutcome,
  releaseSessionRoute,
} from '#/views/k8s/helm/releaseSession';

import {
  createHelmEventParser,
  getChartInfo,
  getChartReadme,
  getChartValues,
  installRelease,
  listChartVersions,
  rollbackRelease,
  uninstallRelease,
  upgradeRelease,
} from '../helm';

// 在传输层注入信封，保留真实的拆包、错误处理和业务方法。
const originalAdapter = requestClient.instance.defaults.adapter;
const responses: { code: number; data?: unknown; message?: string }[] = [];

beforeEach(() => {
  setActivePinia(createPinia());
  requestClient.instance.defaults.adapter = async (config) => {
    const data = responses.shift();
    if (!data) throw new Error('没有更多模拟响应');
    return { config, data, headers: {}, status: 200, statusText: 'OK' };
  };
});

afterEach(() => {
  requestClient.instance.defaults.adapter = originalAdapter;
  responses.length = 0;
});

describe('helm 成功信封', () => {
  it('chart 信息、README、values、版本能读取 code=0 的 data', async () => {
    const values = [
      { name: 'kbtest' },
      '# kbtest',
      'replicaCount: 1',
      [{ version: '0.1.0' }],
    ];
    responses.push(...values.map((data) => ({ code: 0, data })));
    await expect(
      Promise.all([
        getChartInfo('internal', 'kbtest'),
        getChartReadme('internal', 'kbtest'),
        getChartValues('internal', 'kbtest'),
        listChartVersions('internal', 'kbtest'),
      ]),
    ).resolves.toEqual(values);
  });

  it('四种异步操作均接受 202，并把会话带到同一 Release', async () => {
    const data = { sessionId: 'session-123' };
    for (let i = 0; i < 4; i++) responses.push({ code: 202, data });
    const args = ['cluster-b', 'default', 'example'] as const;
    const payload = {
      chart: 'repo/sample',
      name: 'example',
      namespace: 'default',
    };
    const submitted = [
      await installRelease(args[0], args[1], payload),
      await upgradeRelease(...args, payload),
      await rollbackRelease(...args, { revision: 1 }),
      await uninstallRelease(...args),
    ] as const;
    expect(submitted).toEqual([data, data, data, data]);
    expect(releaseSessionRoute(...args, 'rollback', submitted[2])).toEqual({
      path: '/helm/releases/cluster-b/default/example/view',
      query: { action: 'rollback', sessionId: 'session-123' },
    });
  });

  it('其他接口和真正的业务失败仍然拒绝', async () => {
    responses.push(
      { code: 500, message: 'boom' },
      { code: 202 },
      { code: 0 },
      { code: 202 },
    );
    await expect(getChartInfo('internal', 'kbtest')).rejects.toThrow('boom');
    await expect(getChartInfo('internal', 'kbtest')).rejects.toMatchObject({
      code: 202,
    });
    await expect(requestClient.get('/api/x')).rejects.toMatchObject({
      code: 0,
    });
    await expect(requestClient.post('/api/x')).rejects.toMatchObject({
      code: 202,
    });
  });

  it('分块 SSE 区分连接、失败、取消和完成', () => {
    const results: string[] = [];
    const parse = createHelmEventParser((event, type) => {
      results.push(releaseOutcome(event, type));
    });
    parse('event: connected\r\ndata: ready\r\n\r');
    parse('\nevent: FAILED\ndata: {"completed":true,"terminated":true}\n\n');
    parse('data: {"type":"CANCELED","exitCode":137}\n\ndata: {"type":"COM');
    parse('PLETED","exitCode":0}\n\nevent: error\ndata: Session not found\n\n');
    expect(results).toEqual([
      '',
      '操作失败',
      '操作已取消',
      '操作成功',
      '会话不可用',
    ]);
  });
});
