import type { GraphEdge, GraphNode } from '../graph';

import { describe, expect, it } from 'vitest';

import { layoutWithElk } from '../layout-elk';

/**
 * 不分组（groupsTree = []）时的布局契约。
 *
 * 这是**关系图**（relation/components/RelationGraph.vue）的调用方式：
 * 它没有左侧分组树，把全部节点当顶层节点交给 ELK。
 * 这里用真实 ELK（node 下走 elk.bundled 主线程版），不复用 fake ELK，
 * 以便同时验证「ELK 到底有没有真的算」。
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

function edge(source: string, target: string): GraphEdge {
  return {
    category: 'owner',
    id: `${source}->${target}`,
    label: '关联',
    source,
    target,
  };
}

const NODES = [
  node('u-pod', 'Pod', 'web-1', 'alpha'),
  node('u-rs', 'ReplicaSet', 'web-abcdef', 'alpha'),
  node('u-dep', 'Deployment', 'web', 'alpha'),
];
const EDGES = [edge('u-rs', 'u-pod'), edge('u-dep', 'u-rs')];

describe('eLK 布局：无分组（顶层散节点）', () => {
  it('每个对象都要落到 nodes 上，并带上 ELK 给的坐标', async () => {
    const result = await layoutWithElk(NODES, EDGES, []);
    expect(result.nodes.map((n) => n.id).toSorted()).toEqual([
      'u-dep',
      'u-pod',
      'u-rs',
    ]);
    for (const positioned of result.nodes) {
      expect(Number.isFinite(positioned.x)).toBe(true);
      expect(Number.isFinite(positioned.y)).toBe(true);
      expect(positioned.w).toBeGreaterThan(0);
      expect(positioned.h).toBeGreaterThan(0);
    }
    expect(result.groups).toEqual([]);
    expect(result.width).toBeGreaterThan(0);
    expect(result.height).toBeGreaterThan(0);
  });

  it('不分组时边也要产出可绘制的路径', async () => {
    const result = await layoutWithElk(NODES, EDGES, []);
    expect(result.edges.map((e) => e.id).toSorted()).toEqual([
      'u-dep->u-rs',
      'u-rs->u-pod',
    ]);
    for (const e of result.edges) expect(e.d.length).toBeGreaterThan(0);
  });
});
