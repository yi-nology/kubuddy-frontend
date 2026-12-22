import { describe, expect, it, vi } from 'vitest';

import { listK8sObjectDirectly } from '#/api/core/cluster';

import { createInflightGate } from '../inflight';
import { activeListScope, listRow, readDirectPage } from '../resourceList';
import {
  copyResourceBody,
  resourceTarget,
  scaleRequest,
} from '../resourceTarget';

vi.mock('#/api/core/cluster', () => ({ listK8sObjectDirectly: vi.fn() }));

const source = {
  apiVersion: 'apps/v1',
  clusterId: 'b',
  clusterName: 'Beta',
  clusterNameOf: (id: string) => id,
  namespaced: true,
  resource: 'deployments',
};
const object = {
  metadata: {
    name: 'test',
    uid: 'uid-b',
    namespace: 'default',
    resourceVersion: 'v2',
  },
  spec: { template: { image: 'old' } },
};
describe('列表行操作与查询范围', () => {
  it('单范围不使用树中另一个集群，集群级资源不继承名称空间', () => {
    const input = {
      clusterId: 'b',
      mode: 'search' as const,
      namespace: 'dev',
      namespaced: false,
      scopes: ['a/ops'],
    };
    expect(activeListScope(input)).toEqual({
      clusterId: 'b',
      namespace: '',
      onlyOne: true,
    });
    expect(
      activeListScope({ ...input, mode: 'tree', namespaced: true }),
    ).toMatchObject({ clusterId: 'a', namespace: 'ops' });
    expect(
      activeListScope({ ...input, mode: 'tree', scopes: ['a', 'b'] }).onlyOne,
    ).toBe(false);
  });
  it('目标绑定原行，不随表格数据刷新改变，删除包含 UID', () => {
    const item = {
      clusterId: 'b',
      clusterName: 'Beta',
      data: structuredClone(object),
    };
    const target = listRow(item, source).__target;
    item.clusterId = 'a';
    item.data.metadata.uid = 'uid-a';
    expect(target).toMatchObject({
      clusterId: 'b',
      uid: 'uid-b',
      label: 'Beta (b) / default / deployments / test',
      path: '/apis/apps/v1/namespaces/default/deployments/test',
    });
    expect(Object.isFrozen(target)).toBe(true);
  });
  it('缓存没有集群 ID 时不生成操作目标，单集群直连校验响应来源', () => {
    expect(listRow({ data: object }, source).__target).toBeNull();
    expect(listRow({ data: object }, source, 'b').__target?.clusterId).toBe(
      'b',
    );
    expect(() =>
      listRow({ clusterId: 'a', data: object }, source, 'b'),
    ).toThrow('返回对象与请求的集群不一致');
    expect(
      resourceTarget(source, { metadata: { name: 'missing-ns' } }),
    ).toBeNull();
  });
  it('伸缩只写副本数，创建副本才清除版本号', () => {
    const target = resourceTarget(source, object);
    if (!target) throw new Error('未解析出操作目标');
    expect(scaleRequest(target, 0)).toEqual({
      clusterId: 'b',
      path: `${target.path}/scale`,
      body: { spec: { replicas: 0 } },
    });
    expect(() =>
      scaleRequest({ ...target, resource: 'daemonsets' }, 1),
    ).toThrow('无效的伸缩对象或副本数');
    expect(() => scaleRequest(target, -1)).toThrow('无效的伸缩对象或副本数');
    expect(copyResourceBody(object).metadata).toEqual({
      name: 'test-copy',
      namespace: 'default',
    });
    expect(object.metadata.resourceVersion).toBe('v2');
  });
  it('直连后续页保留所有筛选参数', async () => {
    vi.mocked(listK8sObjectDirectly).mockResolvedValue({
      list: [{ data: object }],
    });
    const result = await readDirectPage(
      { ...source, name: 'test', namespace: 'default' },
      'cursor',
    );
    expect(result.rows[0]?.__clusterId).toBe('b');
    expect(listK8sObjectDirectly).toHaveBeenCalledWith({
      apiVersion: 'apps/v1',
      clusterId: 'b',
      continueToken: 'cursor',
      name: 'test',
      namespace: 'default',
      resource: 'deployments',
      limit: 100,
    });
  });
  it('快速 A B A 往返时只忽略同一轮的重复取数', () => {
    const gate = createInflightGate();
    expect(['a', 'a', 'b', 'a'].map((key) => gate.tryEnter(key, true))).toEqual(
      ['run', 'pending', 'run', 'run'],
    );
  });
});
