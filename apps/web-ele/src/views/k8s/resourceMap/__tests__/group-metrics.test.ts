import type { GraphNode } from '../graph';

import { describe, expect, it } from 'vitest';

import {
  childCount,
  defaultCollapsed,
  directKindSummary,
  groupByNamespace,
  isGroupNode,
} from '../graph';

/**
 * 组指标口径（对齐原版 GroupNode / applyCollapsed）。
 *
 * 原版：
 *   · 计数徽标 = **直接**子节点数（不是递归对象数）；
 *   · 折叠态 chips = **直接**子节点的 Kind 分布；
 *   · 默认折叠 = 直接子节点 > 10 或该组自带边。
 */

function node(
  id: string,
  kind: string,
  name: string,
  namespace: string,
): GraphNode {
  return {
    clusterId: 'c1',
    id,
    kind,
    kubeObject: { kind, metadata: { name, namespace, uid: id } },
    label: name,
    namespace,
    sourceId: kind.toLowerCase(),
    subtitle: `${kind} / ${namespace}`,
    weight: 500,
  } as GraphNode;
}

function edge(source: string, target: string) {
  return {
    category: 'owner',
    id: `${source}->${target}`,
    label: '关联',
    source,
    target,
  };
}

describe('组指标口径（对齐原版 GroupNode）', () => {
  const ns = node('n1', 'Pod', 'web-1', 'shop');
  const svc = node('n2', 'Service', 'web', 'shop');
  const cm = node('n3', 'ConfigMap', 'web-env', 'shop');
  const secret = node('n4', 'Secret', 'web-secret', 'shop');
  const nodes = [ns, svc, cm, secret];
  const edges = [edge('n1', 'n2')];

  it('徽标 = 直接子节点数（命名空间组算子组 + 散对象）', () => {
    const groups = groupByNamespace(nodes, edges);
    const shop = groups[0];
    if (!shop) throw new Error('missing namespace group');
    // 子节点 = [连通分量组(2 个对象), 散 ConfigMap, 散 Secret] = 3。
    expect(childCount(shop)).toBe(3);
    expect(shop?.nodes?.length).toBe(3);
    // 子组本身也是组。
    const cc = shop?.nodes?.[0];
    if (!cc) throw new Error('missing connected component group');
    expect(isGroupNode(cc)).toBe(true);
    expect(childCount(cc)).toBe(2);
  });

  it('chips 只统计直接子节点的 Kind', () => {
    const groups = groupByNamespace(nodes, edges);
    const shop = groups[0];
    if (!shop) throw new Error('missing namespace group');
    // 直接子节点：连通分量组（kind 取代表对象 Pod）+ ConfigMap + Secret。
    expect(directKindSummary(shop)).toEqual([
      { count: 1, kind: 'ConfigMap' },
      { count: 1, kind: 'Pod' },
      { count: 1, kind: 'Secret' },
    ]);
    // 连通分量组的 chips = 组内两个对象的 Kind。
    const cc = shop.nodes?.[0];
    if (!cc) throw new Error('missing connected component group');
    expect(directKindSummary(cc)).toEqual([
      { count: 1, kind: 'Pod' },
      { count: 1, kind: 'Service' },
    ]);
  });

  it('默认折叠 = 直接子节点 > 10 或该组自带边', () => {
    const groups = groupByNamespace(nodes, edges);
    const shop = groups[0];
    if (!shop) throw new Error('missing namespace group');
    const cc = shop.nodes?.[0];
    if (!cc) throw new Error('missing connected component group');
    // 命名空间组：3 个子节点、无边 ⇒ 默认展开。
    expect(defaultCollapsed(shop)).toBe(false);
    // 连通分量组：带边 ⇒ 默认折叠。
    expect(defaultCollapsed(cc)).toBe(true);
  });
});
