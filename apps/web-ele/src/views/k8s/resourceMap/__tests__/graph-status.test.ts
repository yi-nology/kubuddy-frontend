import type { GraphEdge, GraphNode } from '../graph';

import { describe, expect, it } from 'vitest';

import {
  expandByContext,
  groupByInstance,
  groupByMode,
  groupByNamespace,
  groupByNode,
} from '../graph';
import { objectStatus } from '../status';

/** 造一个对象节点（只填分组/状态用到的字段）。 */
function node(
  id: string,
  kind: string,
  name: string,
  namespace: string,
  extra: Record<string, any> = {},
): GraphNode {
  return {
    clusterId: 'c1',
    id,
    kind,
    kubeObject: {
      kind,
      metadata: {
        labels: extra.labels ?? {},
        name,
        namespace,
        ownerReferences: extra.ownerReferences ?? [],
        uid: id,
      },
      spec: extra.spec ?? {},
      status: extra.status ?? {},
    },
    label: name,
    namespace,
    sourceId: kind.toLowerCase(),
    subtitle: namespace ? `${kind} / ${namespace}` : kind,
    weight: 500,
  } as GraphNode;
}

/** 造一条关系边。 */
function edge(source: string, target: string): GraphEdge {
  return {
    category: 'owner',
    id: `${source}->${target}`,
    label: 'owner',
    source,
    target,
  };
}

describe('objectStatus（对齐原版 正常/警告/错误）', () => {
  it('pod：CrashLoopBackOff ⇒ 警告（原版 Fr()：未 ready 即警告）', () => {
    const pod = node('p1', 'Pod', 'web-1', 'ns', {
      status: {
        containerStatuses: [
          { ready: false, state: { waiting: { reason: 'CrashLoopBackOff' } } },
        ],
        phase: 'Running',
      },
    });
    expect(objectStatus(pod.kubeObject)).toBe('warning');
  });

  it('pod：Running 且容器全部 Ready ⇒ 正常', () => {
    const pod = node('p2', 'Pod', 'web-2', 'ns', {
      status: {
        containerStatuses: [{ ready: true, state: { running: {} } }],
        phase: 'Running',
      },
    });
    expect(objectStatus(pod.kubeObject)).toBe('success');
  });

  it('pod：Pending ⇒ 警告', () => {
    const pod = node('p3', 'Pod', 'web-3', 'ns', {
      status: { phase: 'Pending' },
    });
    expect(objectStatus(pod.kubeObject)).toBe('warning');
  });

  it('pod：Succeeded ⇒ 警告（对齐原版：容器不再 Ready，画布上是橙色告警卡）', () => {
    const pod = node('p3b', 'Pod', 'job-done', 'ns', {
      status: {
        containerStatuses: [
          {
            ready: false,
            state: { terminated: { exitCode: 0, reason: 'Completed' } },
          },
        ],
        phase: 'Succeeded',
      },
    });
    expect(objectStatus(pod.kubeObject)).toBe('warning');
  });

  it('deployment：就绪不足 ⇒ 警告；1/1 ⇒ 正常（对齐原版 Fr()/Lr()）', () => {
    const zero = node('d1', 'Deployment', 'a', 'ns', {
      spec: { replicas: 1 },
      status: { readyReplicas: 0 },
    });
    const half = node('d2', 'Deployment', 'b', 'ns', {
      spec: { replicas: 2 },
      status: { readyReplicas: 1 },
    });
    const full = node('d3', 'Deployment', 'c', 'ns', {
      spec: { replicas: 1 },
      status: { availableReplicas: 1, readyReplicas: 1 },
    });
    expect(objectStatus(zero.kubeObject)).toBe('warning');
    expect(objectStatus(half.kubeObject)).toBe('warning');
    expect(objectStatus(full.kubeObject)).toBe('success');
  });

  it('deployment：Progressing=False ⇒ 错误（原版 wo() 命中 False/Unknown）', () => {
    const bad = node('d4', 'Deployment', 'stalled', 'ns', {
      spec: { replicas: 1 },
      status: {
        conditions: [{ status: 'False', type: 'Progressing' }],
        readyReplicas: 1,
      },
    });
    expect(objectStatus(bad.kubeObject)).toBe('error');
  });

  it('ingress：无 LB 地址 ⇒ 警告（原版 Fr()）', () => {
    const ing = node('i1', 'Ingress', 'web', 'ns', { status: {} });
    expect(objectStatus(ing.kubeObject)).toBe('warning');
  });

  it('pVC：Pending ⇒ 警告，Bound ⇒ 正常', () => {
    const pending = node('v1', 'PersistentVolumeClaim', 'pvc-1', 'ns', {
      status: { phase: 'Pending' },
    });
    const bound = node('v2', 'PersistentVolumeClaim', 'pvc-2', 'ns', {
      status: { phase: 'Bound' },
    });
    expect(objectStatus(pending.kubeObject)).toBe('warning');
    expect(objectStatus(bound.kubeObject)).toBe('success');
  });
});

describe('groupByMode（原版「分组方式」）', () => {
  const rs = node('rs1', 'ReplicaSet', 'web-5d8f9c7b6', 'shop', {
    ownerReferences: [{ name: 'web', uid: 'dep1' }],
  });
  const pod = node('p1', 'Pod', 'web-5d8f9c7b6-abcde', 'shop', {
    labels: { app: 'web' },
    spec: { nodeName: 'node-1' },
    status: { phase: 'Running' },
  });
  const secret = node('s1', 'Secret', 'web-secret', 'shop');
  const dep = node('dep1', 'Deployment', 'web', 'shop', {
    labels: { app: 'web' },
    spec: { replicas: 1 },
    status: { readyReplicas: 1 },
  });
  const nodes = [dep, rs, pod, secret];
  const edges = [edge('p1', 'rs1'), edge('rs1', 'dep1')];

  it('按命名空间：一个 shop 组，含 4 个对象', () => {
    const groups = groupByNamespace(nodes, edges);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe('shop');
    const count = (g: GraphNode): number =>
      g.nodes?.reduce((sum, c) => sum + count(c), 0) ?? 1;
    if (!groups[0]) throw new Error('missing namespace group');
    expect(count(groups[0])).toBe(4);
  });

  it('按实例：只按 app.kubernetes.io/instance / app / k8s-app 标签分组，无标签不分组', () => {
    const groups = groupByInstance(nodes, edges);
    const byLabel = new Map(groups.map((g) => [g.label, g]));
    expect(byLabel.get('web')?.groupSubtitle).toBe('实例');
    // 只有带 app 标签的 Deployment 与 Pod 入组（ReplicaSet 无标签不按 owner 猜测）。
    expect(
      (byLabel.get('web')?.nodes ?? [])
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['dep1', 'p1']);
    // 原版：无实例标签的对象直接摊平在顶层，不建「（无实例）」桶。
    expect(byLabel.has('（无实例）')).toBe(false);
    expect(groups.some((g) => g.id === 'rs1')).toBe(true);
    expect(groups.some((g) => g.id === 's1')).toBe(true);
  });

  it('按节点：只把 Pod 归到 spec.nodeName，非 Pod 对象摊平在顶层', () => {
    const groups = groupByNode(nodes, edges);
    const byLabel = new Map(groups.map((g) => [g.label, g]));
    expect(byLabel.get('node-1')?.groupSubtitle).toBe('节点');
    // 原版只按 Pod 的 nodeName 分组：node-1 组里只有 pod 一个成员，Deployment/RS/Secret 都在顶层。
    expect((byLabel.get('node-1')?.nodes ?? []).map((n) => n.id)).toEqual([
      'p1',
    ]);
    expect(byLabel.has('web-secret')).toBe(true);
    expect(
      groups
        .filter((g) => !g.nodes)
        .map((g) => g.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['dep1', 'rs1', 's1']);
  });

  it('groupByMode 分发：未知口径回落到命名空间', () => {
    const groups = groupByMode(nodes, edges, 'namespace');
    expect(groups[0]?.groupSubtitle).toBe('命名空间');
  });
});

describe('expandByContext（状态过滤保留连通上下文）', () => {
  it('种子节点所在连通分量整块保留，孤立的无关节点被裁掉', () => {
    const a = node('a', 'Pod', 'a', 'ns');
    const b = node('b', 'ReplicaSet', 'b', 'ns');
    const c = node('c', 'Deployment', 'c', 'ns');
    const d = node('d', 'ConfigMap', 'd', 'ns');
    const edges = [edge('a', 'b'), edge('b', 'c')];
    const out = expandByContext([a, b, c, d], edges, new Set(['a'])).map(
      (n) => n.id,
    );
    expect(out.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('多个种子落在不同连通分量时取并集', () => {
    const a = node('a', 'Pod', 'a', 'ns');
    const b = node('b', 'ReplicaSet', 'b', 'ns');
    const c = node('c', 'Pod', 'c', 'ns');
    const d = node('d', 'Secret', 'd', 'ns');
    const edges = [edge('a', 'b'), edge('c', 'd')];
    const out = expandByContext([a, b, c, d], edges, new Set(['a', 'c'])).map(
      (n) => n.id,
    );
    expect(out.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('没有种子时返回空集；指向集合外的边不影响结果', () => {
    const a = node('a', 'Pod', 'a', 'ns');
    expect(expandByContext([a], [edge('a', 'x')], new Set())).toEqual([]);
    const out = expandByContext([a], [edge('a', 'x')], new Set(['a']));
    expect(out.map((n) => n.id)).toEqual(['a']);
  });
});
