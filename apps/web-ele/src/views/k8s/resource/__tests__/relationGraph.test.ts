import type { GraphEdge, GraphNode } from '../../resourceMap/graph';

import { describe, expect, it } from 'vitest';

import {
  filterByCategories,
  hopDistances,
  RELATION_DEPTHS,
  subgraphAround,
  subgraphAroundAnchors,
} from '../relationGraph';

/**
 * 关联资源子图的判据。
 *
 * 原版面板（`KbResourceRelationPanel`）的口径是「以当前对象为圆心、按深度
 * 1–5 展开、按关系类别过滤」。本仓前端自算，这三条规则必须钉死：
 *  · 边按无向处理（否则从 Pod 出发看不到它所属的 Deployment）；
 *  · 深度阈值严格（depth=1 只含直接邻居，不含二阶）；
 *  · 圆心不在节点集合里时返回空子图，而不是静默画一张只有别人的图。
 */
function node(id: string, kind = 'Pod', namespace = 'default'): GraphNode {
  return {
    clusterId: 'c1',
    id,
    kind,
    kubeObject: { kind, metadata: { name: id, namespace, uid: id } },
    label: id,
    namespace,
    sourceId: kind.toLowerCase(),
    subtitle: kind,
    weight: 1,
  };
}

function edge(source: string, target: string, category = 'owner'): GraphEdge {
  return {
    category,
    id: `${source}->${target}`,
    label: category,
    source,
    target,
  };
}

describe('rELATION_DEPTHS', () => {
  it('与原版面板一致：1–5', () => {
    expect([...RELATION_DEPTHS]).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('filterByCategories', () => {
  const edges = [edge('a', 'b', 'owner'), edge('b', 'c', 'selector')];

  it('只保留启用的类别', () => {
    expect(filterByCategories(edges, ['owner']).map((e) => e.category)).toEqual(
      ['owner'],
    );
  });

  it('空集合过滤掉全部', () => {
    expect(filterByCategories(edges, [])).toEqual([]);
  });
});

describe('subgraphAround · 深度裁剪', () => {
  // a -> b -> c -> d（链式）
  const nodes = [node('a'), node('b'), node('c'), node('d')];
  const edges = [edge('a', 'b'), edge('b', 'c'), edge('c', 'd')];

  it('depth=1 只含直接邻居', () => {
    const subset = subgraphAround(nodes, edges, 'a', 1);
    expect(
      subset.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['a', 'b']);
    expect(subset.edges.map((e) => e.id)).toEqual(['a->b']);
  });

  it('depth=2 含二阶', () => {
    const subset = subgraphAround(nodes, edges, 'a', 2);
    expect(
      subset.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['a', 'b', 'c']);
  });

  it('depth=5 取满整条链（不存在的跳数不报错）', () => {
    const subset = subgraphAround(nodes, edges, 'a', 5);
    expect(subset.nodes).toHaveLength(4);
    expect(subset.edges).toHaveLength(3);
  });

  it('边按无向处理：从链尾也能走到链头方向', () => {
    const subset = subgraphAround(nodes, edges, 'd', 1);
    expect(
      subset.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['c', 'd']);
  });

  it('圆心不在集合里 ⇒ 空子图', () => {
    expect(subgraphAround(nodes, edges, 'zzz', 2)).toEqual({
      edges: [],
      nodes: [],
    });
  });

  it('空圆心 ⇒ 空子图', () => {
    expect(subgraphAround(nodes, edges, '', 2)).toEqual({
      edges: [],
      nodes: [],
    });
  });

  it('指向未知节点的边被忽略（不制造幽灵节点）', () => {
    const subset = subgraphAround([node('a')], [edge('a', 'ghost')], 'a', 2);
    expect(subset.nodes.map((n) => n.id)).toEqual(['a']);
    expect(subset.edges).toEqual([]);
  });
});

describe('hopDistances · 跳数', () => {
  const nodes = [node('a'), node('b'), node('c')];
  const edges = [edge('a', 'b'), edge('b', 'c')];

  it('圆心 0 跳、邻居 1 跳、二阶 2 跳', () => {
    const dist = hopDistances(edges, 'a');
    expect(dist.get('a')).toBe(0);
    expect(dist.get('b')).toBe(1);
    expect(dist.get('c')).toBe(2);
  });

  it('不可达节点不在结果里', () => {
    const dist = hopDistances([edge('a', 'b')], 'a');
    expect(dist.has('c')).toBe(false);
    expect(nodes).toHaveLength(3);
  });
});

describe('subgraphAroundAnchors（对齐原版 Jt 的深度语义）', () => {
  /**
   * 形状（与原版实测同一形态）：
   *   pod — rs — dep         （owner 链）
   *   pod — svc — eps        （selector / owner）
   *   pod — sa               （rbac）
   *   svc — rs               （同层边：两端都是 1 跳 ⇒ 必须被丢掉）
   */
  const nodes = [
    node('pod'),
    node('rs', 'ReplicaSet'),
    node('dep', 'Deployment'),
    node('svc', 'Service'),
    node('eps', 'EndpointSlice'),
    node('sa', 'ServiceAccount'),
  ];
  const edges = [
    edge('rs', 'pod'),
    edge('dep', 'rs'),
    edge('svc', 'pod', 'selector'),
    edge('eps', 'svc', 'owner'),
    edge('sa', 'pod', 'rbac'),
    edge('svc', 'rs', 'selector'),
  ];

  it('锚点集合含 Pod 的控制器 owner 时，Deployment 在 1 跳就能看到', () => {
    const single = subgraphAroundAnchors(nodes, edges, ['pod'], 1);
    const multi = subgraphAroundAnchors(nodes, edges, ['pod', 'rs'], 1);
    expect(
      single.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['pod', 'rs', 'sa', 'svc']);
    // rs 也是第 0 层 ⇒ 它的 owner（dep）落在第 1 层。
    expect(
      multi.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['dep', 'pod', 'rs', 'sa', 'svc']);
  });

  it('深度 2 覆盖原版那份 7 节点集合的形态（含 EndpointSlice）', () => {
    const result = subgraphAroundAnchors(nodes, edges, ['pod', 'rs'], 2);
    expect(
      result.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['dep', 'eps', 'pod', 'rs', 'sa', 'svc']);
  });

  it('只保留层差为 1 的边（同层边丢弃，原版 Math.abs(diff) === 1）', () => {
    const result = subgraphAroundAnchors(nodes, edges, ['pod'], 2);
    expect(
      result.edges
        .map((e) => e.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['dep->rs', 'eps->svc', 'rs->pod', 'sa->pod', 'svc->pod']);
    expect(result.edges.map((e) => e.id)).not.toContain('rs->svc');
  });

  it('锚点全都不在节点集合里时返回空子图', () => {
    expect(subgraphAroundAnchors(nodes, edges, ['nope'], 2)).toEqual({
      edges: [],
      nodes: [],
    });
  });

  it('深度严格：depth=1 不含 2 跳节点', () => {
    const result = subgraphAroundAnchors(nodes, edges, ['pod'], 1);
    expect(result.nodes.map((n) => n.id)).not.toContain('eps');
    expect(result.nodes.map((n) => n.id)).not.toContain('dep');
  });
});
