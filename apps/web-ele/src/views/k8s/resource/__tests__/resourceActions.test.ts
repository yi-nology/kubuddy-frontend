import { beforeEach, describe, expect, it, vi } from 'vitest';

import { listRow } from '../resourceList';
import { useResourceActions } from '../useResourceActions';

const api = vi.hoisted(() => ({
  confirm: vi.fn(),
  deleteCache: vi.fn(),
  deleteLive: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
  prompt: vi.fn(),
  restart: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('#/adapter/element-plus', () => ({
  ElMessage: { error: vi.fn(), success: vi.fn(), warning: api.warn },
  ElMessageBox: { confirm: api.confirm, prompt: api.prompt },
}));
vi.mock('#/api/core/cluster', () => ({ listK8sObjectDirectly: vi.fn() }));
vi.mock('#/api/core/cluster-cache-ext', () => ({
  deleteClusterCacheItems: api.deleteCache,
}));
vi.mock('#/api/core/k8s', () => ({
  k8sDeletePath: api.deleteLive,
  k8sPatchPath: api.patch,
  k8sPostPath: api.post,
}));
vi.mock('#/api/core/k8s-ops', () => ({ restartWorkload: api.restart }));

function demoRow(id: string) {
  return listRow(
    {
      clusterId: id,
      id: `cache-${id}`,
      data: {
        kind: 'Deployment',
        metadata: { name: 'demo', namespace: 'default', uid: `uid-${id}` },
        spec: { replicas: 1, template: { image: 'old' } },
      },
    },
    {
      apiVersion: 'apps/v1',
      clusterNameOf: (cid: string) => `cluster-${cid}`,
      namespaced: true,
      resource: 'deployments',
    },
  );
}

describe('同名对象与行内操作', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('打开删除确认后即使原行被替换，仍只向 B 提交原 UID', async () => {
    const row = demoRow('b');
    const actions = useResourceActions(() => [row], vi.fn());
    api.confirm.mockImplementationOnce(async () => {
      Object.assign(row, demoRow('a'));
    });
    await actions.removeRow(row);
    expect(api.deleteLive).toHaveBeenCalledExactlyOnceWith(
      'b',
      '/apis/apps/v1/namespaces/default/deployments/demo',
      'uid-b',
    );
  });

  it('批量操作有一项缺失集群或 UID 就中止整批，不提交部分删除', async () => {
    const row = demoRow('b');
    const actions = useResourceActions(() => [demoRow('a'), row], vi.fn());
    const original = row.__target;
    if (!original) throw new Error('测试对象缺少目标');
    row.__target = null;
    await actions.batchDelete();
    row.__target = { ...original, uid: '' };
    await actions.batchDelete();
    expect(api.confirm).not.toHaveBeenCalled();
    expect(api.deleteLive).not.toHaveBeenCalled();
    expect(api.warn).toHaveBeenCalledTimes(2);
  });

  it('仅删除归档记录，不对同名存活资源发请求', async () => {
    const row = { ...demoRow('b'), deleteTime: '2026-12-21' };
    const actions = useResourceActions(() => [row], vi.fn());
    api.deleteCache.mockResolvedValueOnce(1);
    await actions.removeRow(row);
    expect(api.deleteCache).toHaveBeenCalledExactlyOnceWith(['cache-b']);
    expect(api.deleteLive).not.toHaveBeenCalled();
  });

  it('刷新选择后，伸缩、重启、复制和标签仍按确认时的集群分别写入', async () => {
    const rows = [demoRow('b'), demoRow('a')];
    const actions = useResourceActions(() => rows, vi.fn());
    api.prompt.mockResolvedValueOnce({ value: '5' });
    await actions.batchScale();
    await actions.batchRestart();
    await actions.batchCopy();
    actions.openBatchLabel();
    rows.length = 0;
    actions.batchLabelText.value = 'env=prod';
    await actions.submitBatchLabel();
    const base = '/apis/apps/v1/namespaces/default/deployments';
    for (const id of ['a', 'b']) {
      expect(api.patch).toHaveBeenCalledWith(id, `${base}/demo/scale`, {
        spec: { replicas: 5 },
      });
      expect(api.restart).toHaveBeenCalledWith({
        cluster: id,
        kind: 'deployments',
        name: 'demo',
        namespace: 'default',
      });
      expect(api.post).toHaveBeenCalledWith(
        id,
        base,
        expect.objectContaining({
          metadata: {
            annotations: {
              'k8s.kuboard.cn/copied-from': `${id}/default/Deployment/demo`,
            },
            name: 'demo-copy',
            namespace: 'default',
          },
        }),
      );
      expect(api.patch).toHaveBeenCalledWith(id, `${base}/demo`, {
        metadata: { labels: { env: 'prod' } },
      });
    }
    expect(api.patch).toHaveBeenCalledTimes(4);
  });

  it('直连原生 ConfigMap 保留完整 metadata 与 data', () => {
    const obj = {
      data: { key: 'value' },
      metadata: { name: 'config', namespace: 'dev', uid: 'cm' },
    };
    const row = listRow(
      obj,
      {
        apiVersion: 'v1',
        resource: 'configmaps',
        namespaced: true,
        clusterNameOf: () => 'B',
      },
      'b',
    );
    expect(row).toMatchObject({ __raw: obj });
    expect(row.__target?.path).toBe('/api/v1/namespaces/dev/configmaps/config');
  });
});
