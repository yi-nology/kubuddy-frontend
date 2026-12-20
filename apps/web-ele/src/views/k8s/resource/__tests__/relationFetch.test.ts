import type { DirectFetch } from '../relationFetch';

import { describe, expect, it } from 'vitest';

import {
  collectRelationPool,
  configMapNames,
  ownerRefsOf,
  podSelectorOf,
  podSpecOf,
  REVERSE_RESOURCES,
  secretNames,
  sortBySourceOrder,
} from '../relationFetch';

/** 造一个直连接口形态的包装对象（{id, clusterId, data}）。 */
function wrapper(data: any) {
  return { clusterId: 'c1', data, id: data.metadata.uid };
}

function obj(
  kind: string,
  name: string,
  uid: string,
  extra: Record<string, any> = {},
): any {
  return {
    apiVersion: 'v1',
    kind,
    metadata: {
      name,
      namespace: 'ns',
      uid,
      ...extra.metadata,
    },
    ...Object.fromEntries(
      Object.entries(extra).filter(([key]) => key !== 'metadata'),
    ),
  };
}

/**
 * 原版取数口径的假集群：
 *   Pod → ReplicaSet → Deployment（owner 链）
 *   Pod → SA / PVC / ConfigMap（名字引用）
 *   Service → Pod（selector，反向列举）
 *   EndpointSlice → Service（owner，反向列举）
 *   unrelated-service / unrelated-pod 必须**不进图**（BFS 过滤），
 *   但 unrelated-service 会在候补池里（列举而来）。
 */
function makeCluster() {
  const pod = obj('Pod', 'p', 'pod', {
    metadata: {
      // labels 与 Service 的 selector 对上，Service 锚点才能按 selector 取到它。
      labels: { app: 'x' },
      ownerReferences: [
        { apiVersion: 'apps/v1', kind: 'ReplicaSet', name: 'rs-1', uid: 'rs' },
      ],
    },
    spec: {
      containers: [],
      serviceAccountName: 'default',
      volumes: [
        { persistentVolumeClaim: { claimName: 'pvc-1' } },
        { configMap: { name: 'cm-1' } },
      ],
    },
  });
  const replicaSet = obj('ReplicaSet', 'rs-1', 'rs', {
    metadata: {
      ownerReferences: [
        {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          name: 'dep-1',
          uid: 'dep',
        },
      ],
    },
  });
  const deployment = obj('Deployment', 'dep-1', 'dep');
  // 历史 ReplicaSet：Service 锚点会整列列举，Deployment 锚点不会（原版实测如此）。
  const staleReplicaSet = obj('ReplicaSet', 'rs-stale', 'rs-stale', {
    metadata: {
      ownerReferences: [
        {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          name: 'dep-1',
          uid: 'dep',
        },
      ],
    },
  });
  const serviceAccount = obj('ServiceAccount', 'default', 'sa');
  const pvc = obj('PersistentVolumeClaim', 'pvc-1', 'pvc');
  const configMap = obj('ConfigMap', 'cm-1', 'cm');
  const service = obj('Service', 'svc', 'svc', {
    spec: { selector: { app: 'x' } },
  });
  const endpointSlice = obj('EndpointSlice', 'svc-abc', 'eps', {
    metadata: {
      ownerReferences: [
        { apiVersion: 'v1', kind: 'Service', name: 'svc', uid: 'svc' },
      ],
    },
  });
  const unrelatedService = obj('Service', 'other', 'other-svc', {
    spec: { selector: { app: 'y' } },
  });
  const unrelatedPod = obj('Pod', 'other-pod', 'other-pod');

  const byKey = new Map<string, any>([
    ['configmaps/cm-1', wrapper(configMap)],
    ['deployments/dep-1', wrapper(deployment)],
    ['persistentvolumeclaims/pvc-1', wrapper(pvc)],
    ['pods/other-pod', wrapper(unrelatedPod)],
    ['pods/p', wrapper(pod)],
    ['replicasets/rs-1', wrapper(replicaSet)],
    ['serviceaccounts/default', wrapper(serviceAccount)],
    ['services/svc', wrapper(service)],
  ]);
  const lists = new Map<string, any[]>([
    ['endpoints', []],
    ['endpointslices', [wrapper(endpointSlice)]],
    // 全量 pods 列表**不应该被调用**（原版不列举 Pod）。
    ['pods', [wrapper(pod), wrapper(unrelatedPod)]],
    ['replicasets', [wrapper(replicaSet), wrapper(staleReplicaSet)]],
    ['services', [wrapper(service), wrapper(unrelatedService)]],
  ]);

  const calls: { name?: string; ownerUid?: string; resource: string }[] = [];
  const fetchDirect: DirectFetch = async (args) => {
    calls.push({
      name: args.name,
      ownerUid: args.ownerUid,
      resource: args.resource,
    });
    if (args.name)
      return [byKey.get(`${args.resource}/${args.name}`)].filter(Boolean);
    const all = lists.get(args.resource) ?? [];
    // ownerUid 由后端过滤，假实现必须同样生效（否则 owner 下钻会把整批对象放进来）。
    if (args.ownerUid) {
      return all.filter((item) =>
        (item.data?.metadata?.ownerReferences ?? []).some(
          (ref: any) => ref.uid === args.ownerUid,
        ),
      );
    }
    return all;
  };
  return { calls, fetchDirect };
}

const ANCHOR = {
  apiVersion: 'v1',
  clusterId: 'c1',
  kind: 'Pod',
  name: 'p',
  namespace: 'ns',
  resource: 'pods',
};

describe('关系图取数：按锚点引用窄化（对齐原版 gt/xe/narrow）', () => {
  it('深度 2 取到 owner 链与名字引用的对象', async () => {
    const { fetchDirect } = makeCluster();
    const { objects } = await collectRelationPool(ANCHOR, 2, fetchDirect);
    const uids = objects
      .map((item) => item.data.metadata.uid)
      .toSorted((a, b) => a.localeCompare(b));
    // pod + RS(owner) + Deployment(owner 的 owner) + SA/PVC/ConfigMap(名字引用)
    // + Service/EndpointSlice（反向候补）
    expect(uids).toEqual(
      expect.arrayContaining([
        'cm',
        'dep',
        'eps',
        'pod',
        'pvc',
        'rs',
        'sa',
        'svc',
      ]),
    );
  });

  it('深度 1 时不再展开 RS 的 owner（Deployment 不出现）', async () => {
    const { fetchDirect } = makeCluster();
    const { objects } = await collectRelationPool(ANCHOR, 1, fetchDirect);
    const uids = objects.map((item) => item.data.metadata.uid);
    expect(uids).toContain('rs');
    expect(uids).not.toContain('dep');
  });

  it('只允许两类列举：反向候补 + 按 selector 下钻的 Pod', async () => {
    const { calls, fetchDirect } = makeCluster();
    const { objects } = await collectRelationPool(ANCHOR, 2, fetchDirect);
    const listed = calls
      .filter((call) => !call.name)
      .map((call) => call.resource);
    // 只允许【反向候补】services / endpointslices 两类列举。
    // 除此之外的列举（尤其全量 replicasets / deployments / pods）一个都不许有。
    expect(new Set(listed)).toEqual(new Set(REVERSE_RESOURCES));
    // selector 下钻必须过滤：不匹配的 Pod 不进池（否则又回到 19 个节点的老路）。
    const uids = objects.map((item) => item.data.metadata.uid);
    expect(uids).not.toContain('other-pod');
  });

  it('向下只走 selector：工作负载取 matchLabels，Service 取 spec.selector', () => {
    expect(
      podSelectorOf({
        kind: 'Deployment',
        spec: { selector: { matchLabels: { app: 'x' } } },
      }),
    ).toEqual({ app: 'x' });
    expect(
      podSelectorOf({ kind: 'Service', spec: { selector: { app: 'x' } } }),
    ).toEqual({
      app: 'x',
    });
    expect(
      podSelectorOf({
        kind: 'NetworkPolicy',
        spec: { podSelector: { matchLabels: { role: 'db' } } },
      }),
    ).toEqual({ role: 'db' });
  });

  it('不该向下取的情形一律返回 undefined（Pod 无 selector；matchExpressions 不做集合运算）', () => {
    expect(podSelectorOf({ kind: 'Pod', spec: {} })).toBeUndefined();
    expect(
      podSelectorOf({
        kind: 'Deployment',
        spec: {
          selector: {
            matchExpressions: [{ key: 'a', operator: 'In', values: ['b'] }],
          },
        },
      }),
    ).toBeUndefined();
  });

  it('不再按 ownerUid 下钻（原版不做，会把历史 ReplicaSet 全拉进图）', async () => {
    const { calls, fetchDirect } = makeCluster();
    await collectRelationPool(ANCHOR, 3, fetchDirect);
    expect(calls.filter((call) => call.ownerUid)).toEqual([]);
  });

  it('任何锚点都不取 endpoints（原版实测只出现 EndpointSlice）', async () => {
    for (const anchor of [
      ANCHOR,
      {
        ...ANCHOR,
        kind: 'Deployment',
        name: 'dep-1',
        resource: 'deployments',
      } as any,
      { ...ANCHOR, kind: 'Service', name: 'svc', resource: 'services' } as any,
    ]) {
      const run = makeCluster();
      await collectRelationPool(anchor, 4, run.fetchDirect);
      expect(run.calls.some((call) => call.resource === 'endpoints')).toBe(
        false,
      );
    }
  });

  it('service 锚点整列列举 ReplicaSet（原版把历史 RS 也画出来）', async () => {
    const { objects } = await collectRelationPool(
      { ...ANCHOR, kind: 'Service', name: 'svc', resource: 'services' },
      4,
      makeCluster().fetchDirect,
    );
    const names = objects
      .filter((item) => item.data.kind === 'ReplicaSet')
      .map((item) => item.data.metadata.name)
      .toSorted((a, b) => a.localeCompare(b));
    expect(names).toEqual(['rs-1', 'rs-stale']);
  });

  it('取数失败的资源名如实回报，不静默', async () => {
    const { fetchDirect } = makeCluster();
    const failing: DirectFetch = async (args) => {
      if (args.resource === 'configmaps') throw new Error('403');
      return fetchDirect(args);
    };
    const { failed } = await collectRelationPool(ANCHOR, 2, failing);
    expect(failed).toContain('configmaps');
  });
});

describe('关系图取数：引用抽取小工具', () => {
  it('pod / 工作负载 / CronJob 都能取到模板 spec', () => {
    expect(podSpecOf({ spec: { containers: [] } })).toBeTruthy();
    expect(
      podSpecOf({ spec: { template: { spec: { containers: [] } } } }),
    ).toBeTruthy();
    expect(
      podSpecOf({
        spec: {
          jobTemplate: { spec: { template: { spec: { containers: [] } } } },
        },
      }),
    ).toBeTruthy();
    expect(podSpecOf({ spec: {} })).toBeUndefined();
  });

  it('extracts ConfigMap / Secret / owner 引用', () => {
    const spec = {
      containers: [
        { envFrom: [{ configMapRef: { name: 'cm-env' } }] },
        { env: [{ valueFrom: { secretKeyRef: { name: 'sec-env' } } }] },
      ],
      imagePullSecrets: [{ name: 'sec-pull' }],
      volumes: [
        { configMap: { name: 'cm-vol' } },
        { projected: { sources: [{ secret: { name: 'sec-proj' } }] } },
      ],
    };
    expect(
      configMapNames(spec).toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['cm-env', 'cm-vol']);
    expect(
      secretNames(spec).toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['sec-env', 'sec-proj', 'sec-pull']);
    expect(
      ownerRefsOf({
        metadata: {
          ownerReferences: [
            { kind: 'ReplicaSet', name: 'rs-1', uid: 'rs' },
            { kind: 'SomethingUnknown', name: 'x', uid: 'x' },
          ],
        },
      }),
    ).toEqual([{ name: 'rs-1', resource: 'replicasets' }]);
  });
});

describe('关系图取数：列内行序（原版 gt 的 source 顺序）', () => {
  const nodes = [
    { id: 'sa', kind: 'ServiceAccount' },
    { id: 'pvc', kind: 'PersistentVolumeClaim' },
    { id: 'svc', kind: 'Service' },
    { id: 'rs', kind: 'ReplicaSet' },
    { id: 'eps', kind: 'EndpointSlice' },
    { id: 'pod', kind: 'Pod' },
  ];

  it('pod 锚点：ReplicaSet → Service → EndpointSlice → ServiceAccount → PVC', () => {
    const sorted = sortBySourceOrder(nodes, 'Pod', 'pods').map((n) => n.id);
    expect(sorted).toEqual(['pod', 'rs', 'svc', 'eps', 'sa', 'pvc']);
  });

  it('deployment 锚点：PVC 排在 ReplicaSet 之上（原版实测列内次序）', () => {
    const sorted = sortBySourceOrder(nodes, 'Deployment', 'deployments').map(
      (n) => n.id,
    );
    expect(sorted).toEqual(['pvc', 'rs', 'pod', 'svc', 'eps', 'sa']);
  });

  it('未知 kind 退回自身资源顺序（不改变输入顺序）', () => {
    const sorted = sortBySourceOrder(nodes, 'SomethingElse', 'somethings');
    expect(sorted.map((n) => n.id)).toEqual(nodes.map((n) => n.id));
  });
});
