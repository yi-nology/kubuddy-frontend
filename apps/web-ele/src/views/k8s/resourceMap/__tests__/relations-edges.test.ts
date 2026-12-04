import type { GraphNode } from '../graph';

import { describe, expect, it } from 'vitest';

import { buildEdges } from '../graph';
import { RELATION_RULES } from '../relations';

/** 造一个节点（sourceId 用资源名，与 dataSources 一致）。 */
function node(
  sourceId: string,
  obj: Record<string, any>,
  namespace = 'ns',
): GraphNode {
  const kind = obj.kind ?? 'Unknown';
  const name = obj.metadata?.name ?? 'x';
  return {
    clusterId: 'c1',
    id: obj.metadata?.uid ?? `${kind}/${name}`,
    kind,
    kubeObject: { kind, ...obj },
    label: name,
    namespace,
    sourceId,
    subtitle: `${kind} / ${namespace}`,
    weight: 500,
  } as GraphNode;
}

const rules = RELATION_RULES.filter((r) => r.category !== 'webhook');

describe('关系边：rbac / ServiceAccount', () => {
  it('job 用 spec.template.spec.serviceAccountName 指向 ServiceAccount', () => {
    const sa = node('serviceaccounts', {
      kind: 'ServiceAccount',
      metadata: { name: 'builder', uid: 'sa-1' },
    });
    const job = node('jobs', {
      kind: 'Job',
      metadata: { name: 'build', uid: 'job-1' },
      spec: { template: { spec: { serviceAccountName: 'builder' } } },
    });
    const edges = buildEdges([sa, job], rules);
    const hit = edges.filter(
      (e) => e.source === 'job-1' && e.target === 'sa-1',
    );
    expect(hit).toHaveLength(1);
    expect(hit[0]?.category).toBe('rbac');
    expect(hit[0]?.label).toBe('使用 SA');
  });

  it('job 的 Pod 模板不写在 spec 顶层时不会误连（防止 podSpec 误用回归）', () => {
    const sa = node('serviceaccounts', {
      kind: 'ServiceAccount',
      metadata: { name: 'builder', uid: 'sa-2' },
    });
    const job = node('jobs', {
      kind: 'Job',
      metadata: { name: 'build2', uid: 'job-2' },
      // 只有顶层 serviceAccountName（K8s 里 Job 没这个字段），不应建边
      spec: { serviceAccountName: 'builder' },
    });
    const edges = buildEdges([sa, job], rules);
    expect(edges.filter((e) => e.target === 'sa-2')).toHaveLength(0);
  });
});

describe('关系边：selector / 同命名空间约束', () => {
  it('service 的选择器匹配同命名空间的 Pod，跨命名空间不建边', () => {
    const svc = node('services', {
      kind: 'Service',
      metadata: { name: 'web', uid: 'svc-1' },
      spec: { selector: { app: 'web' } },
    });
    const sameNs = node('pods', {
      kind: 'Pod',
      metadata: { labels: { app: 'web' }, name: 'web-1', uid: 'pod-1' },
    });
    const otherNs = node(
      'pods',
      {
        kind: 'Pod',
        metadata: { labels: { app: 'web' }, name: 'web-2', uid: 'pod-2' },
      },
      'other',
    );
    const edges = buildEdges([svc, sameNs, otherNs], rules);
    const sel = edges.filter((e) => e.category === 'selector');
    expect(sel.map((e) => e.target)).toEqual(['pod-1']);
  });
});
