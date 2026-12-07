import { beforeEach, describe, expect, it, vi } from 'vitest';

import { KubuddyApiError } from '#/api/request';

import {
  getChartInfo,
  getChartReadme,
  getChartValues,
  listChartVersions,
} from '../helm';

/**
 * 回归：Chart 详情四个接口必须容忍 `code:0` 的成功信封。
 *
 * 背景（2026-12-07 在 43 环境实测）：后端 `/charts/{repo}/{name}/chart-info`
 * 的成功响应是 `{code:0, data:{...}}`，而客户端信封只认 200 ⇒ 不包 `loose()`
 * 就会被当成失败抛出，`Promise.all` 里连带 README / values 一起作废，
 * Chart 详情抽屉表现为「字段全空 + 暂无 README」。
 */
const getMock = vi.fn();

vi.mock('#/api/request', async () => {
  const actual =
    await vi.importActual<typeof import('#/api/request')>('#/api/request');
  return {
    ...actual,
    requestClient: {
      get: (...args: unknown[]) => getMock(...args),
    },
  };
});

describe('chart 详情接口容忍 code:0', () => {
  beforeEach(() => {
    getMock.mockReset();
  });

  it('chart-info 遇到 code:0 时返回 data 而不是抛错', async () => {
    getMock.mockRejectedValue(
      new KubuddyApiError(0, '请求失败', { name: 'kbtest', version: '0.1.0' }),
    );
    await expect(getChartInfo('kb-internal', 'kbtest')).resolves.toEqual({
      name: 'kbtest',
      version: '0.1.0',
    });
  });

  it('readme / values / versions 同样容忍 code:0', async () => {
    getMock.mockRejectedValueOnce(
      new KubuddyApiError(0, '请求失败', '# kbtest'),
    );
    await expect(getChartReadme('kb-internal', 'kbtest')).resolves.toBe(
      '# kbtest',
    );

    getMock.mockRejectedValueOnce(
      new KubuddyApiError(0, '请求失败', 'replicaCount: 1'),
    );
    await expect(getChartValues('kb-internal', 'kbtest')).resolves.toBe(
      'replicaCount: 1',
    );

    getMock.mockRejectedValueOnce(
      new KubuddyApiError(0, '请求失败', [{ version: '0.1.0' }]),
    );
    await expect(listChartVersions('kb-internal', 'kbtest')).resolves.toEqual([
      { version: '0.1.0' },
    ]);
  });

  it('真正失败（非 0/202）仍然抛出', async () => {
    getMock.mockRejectedValue(new KubuddyApiError(500, 'boom'));
    await expect(getChartInfo('kb-internal', 'kbtest')).rejects.toThrow('boom');
  });
});
