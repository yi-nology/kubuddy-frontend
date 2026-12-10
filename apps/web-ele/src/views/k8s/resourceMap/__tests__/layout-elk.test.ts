import type { GraphEdge, GraphNode } from '../graph';

import { describe, expect, it, vi } from 'vitest';

import { groupByNamespace } from '../graph';
import { layoutWithElk } from '../layout-elk';

/**
 * 折叠（上游 collapsed 语义）的判据。
 *
 * 上游 GraphCanvas-*.js 的 group 节点带 `collapsed` 标记，可见性遍历遇到折叠组
 * 就不再下钻子节点。这里用假 ELK 替掉真实布局，只验证**我们这一侧的契约**：
 *   1. 折叠组交给 ELK 的是空容器 + 最小尺寸约束（否则 ELK 给 0×0）；
 *   2. 折叠组的成员既不出现在 nodes 里，也不落成顶层散节点；
 *   3. 端点落在折叠组里的边不再产出（否则 ELK 会收到悬空边）；
 *   4. 摊平后组容器如实带回 collapsed / count。
 * ELK 是否真的按最小尺寸撑开容器，由 /tmp 的独立实验取证，不在单测范围。
 */

/** 每次 layout 收到的图（结构断言用）。 */
const { passed } = vi.hoisted(() => ({ passed: [] as any[] }));

vi.mock('elkjs/lib/elk-api.js', () => ({
  default: class FakeElk {
    async layout(graph: any) {
      passed.push(structuredClone(graph));
      return fakeLayout(graph);
    }
  },
}));

/** 造一个对象节点（只填布局/摊平用到的字段）。 */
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

/** 造一条边（上游边 id 口径 = source->target）。 */
function edge(source: string, target: string): GraphEdge {
  return {
    category: 'owner',
    id: `${source}->${target}`,
    label: '关联',
    source,
    target,
  };
}

/** 假 ELK：按节点自带的尺寸约束摆位置，只为跑通摊平。 */
function fakeLayout(graph: any) {
  const abs = new Map<string, { h: number; w: number; x: number; y: number }>();
  let cursor = 40;
  let maxRight = 0;
  let maxBottom = 0;

  for (const child of graph.children ?? []) {
    const leaves: any[] = child.children ?? [];
    if (leaves.length > 0) {
      let height = 44;
      leaves.forEach((leaf, i) => {
        leaf.x = 14;
        leaf.y = 30 + i * (Number(leaf.height) + 10);
        height = leaf.y + Number(leaf.height) + 14;
      });
      child.width = 240;
      child.height = height;
    } else if (child.layoutOptions?.['elk.nodeSize.constraints']) {
      const min: string = child.layoutOptions['elk.nodeSize.minimum'] ?? '';
      const hit = /\((\d+),\s*(\d+)\)/.exec(min);
      child.width = Number(hit?.[1] ?? 0);
      child.height = Number(hit?.[2] ?? 0);
    } else {
      child.width ??= 220;
      child.height ??= 80;
    }
    child.x = cursor;
    child.y = 40;
    cursor += Number(child.width) + 60;
    maxRight = Math.max(maxRight, child.x + Number(child.width));
    maxBottom = Math.max(maxBottom, child.y + Number(child.height));
    abs.set(child.id, {
      h: Number(child.height),
      w: Number(child.width),
      x: child.x,
      y: child.y,
    });
    for (const leaf of leaves) {
      abs.set(leaf.id, {
        h: Number(leaf.height),
        w: Number(leaf.width),
        x: child.x + leaf.x,
        y: child.y + leaf.y,
      });
    }
  }

  const attach = (owner: any, dx: number, dy: number) => {
    for (const e of owner.edges ?? []) {
      const from = abs.get(e.sources?.[0]);
      const to = abs.get(e.targets?.[0]);
      if (!from || !to) continue;
      e.sections = [
        {
          endPoint: { x: to.x - dx + to.w / 2, y: to.y - dy + to.h / 2 },
          startPoint: {
            x: from.x - dx + from.w / 2,
            y: from.y - dy + from.h / 2,
          },
        },
      ];
    }
  };
  for (const child of graph.children ?? []) attach(child, child.x, child.y);
  attach(graph, 0, 0);

  graph.width = maxRight + 20;
  graph.height = maxBottom + 20;
  return graph;
}

/** 固定夹具：两个命名空间各 2 个对象 + 1 条跨组边。 */
function fixture() {
  const nodes = [
    node('a1', 'Pod', 'web-1', 'alpha'),
    node('a2', 'Service', 'web', 'alpha'),
    node('b1', 'Pod', 'api-1', 'beta'),
    node('b2', 'Service', 'api', 'beta'),
  ];
  const edges = [edge('a1', 'a2'), edge('b1', 'b2'), edge('a2', 'b1')];
  return { edges, nodes, tree: groupByNamespace(nodes, edges) };
}

describe('eLK 布局：分组折叠（对齐上游 collapsed）', () => {
  it('折叠组交给 ELK 的是空容器 + 最小尺寸约束，成员不进根图', async () => {
    const { edges, nodes, tree } = fixture();
    passed.length = 0;
    await layoutWithElk(nodes, edges, tree, {
      collapsedGroups: ['group:命名空间-alpha'],
    });
    const graph = passed[0];
    const alpha = (graph.children ?? []).find(
      (c: any) => c.id === 'group:group:命名空间-alpha',
    );
    expect(alpha).toBeTruthy();
    expect(alpha.children).toEqual([]);
    expect(alpha.layoutOptions?.['elk.nodeSize.constraints']).toBe(
      'MINIMUM_SIZE',
    );
    // 折叠框要容下「标题行 + 一行 Kind chips」（原版折叠后的形态）。
    expect(alpha.layoutOptions?.['elk.nodeSize.minimum']).toBe('(300, 132)');
    // 折叠组的成员一个都不许落成顶层散节点。
    const rootLeafIds = (graph.children ?? [])
      .filter((c: any) => !c.children)
      .map((c: any) => c.id);
    expect(rootLeafIds).not.toContain('a1');
    expect(rootLeafIds).not.toContain('a2');
    // 端点落在折叠组里的边整体丢弃（否则 ELK 收到悬空边）。
    expect((graph.edges ?? []).map((e: any) => e.id)).toEqual([]);
  });

  it('摊平后折叠组带回 collapsed / count / chips，成员不出现在 nodes 里', async () => {
    const { edges, nodes, tree } = fixture();
    const result = await layoutWithElk(nodes, edges, tree, {
      collapsedGroups: ['group:命名空间-alpha'],
    });
    const alpha = result.groups.find((g) => g.id === 'group:命名空间-alpha');
    const beta = result.groups.find((g) => g.id === 'group:命名空间-beta');
    expect(alpha).toMatchObject({ collapsed: true, count: 2, h: 132, w: 300 });
    expect(beta).toMatchObject({ collapsed: false, count: 2 });
    // 折叠态 chips：框内渲染 `Kind ×N`（数量降序），这是本轮新增的渲染输入。
    expect(alpha?.chips).toEqual([
      { count: 1, kind: 'Pod' },
      { count: 1, kind: 'Service' },
    ]);
    expect(result.nodes.map((n) => n.id).toSorted()).toEqual(['b1', 'b2']);
  });

  it('容器宽高比透传给 elk.aspectRatio（对齐原版 ResizeObserver）', async () => {
    const { edges, nodes, tree } = fixture();
    passed.length = 0;
    await layoutWithElk(nodes, edges, tree, { aspectRatio: 1.9 });
    const graph = passed[0];
    expect(graph.layoutOptions?.['elk.aspectRatio']).toBe('1.9');
  });

  it('对象节点尺寸对齐原版 220×80', async () => {
    const { edges, nodes, tree } = fixture();
    passed.length = 0;
    await layoutWithElk(nodes, edges, tree);
    const graph = passed[0];
    const leaf = (graph.children ?? []).flatMap(
      (c: any) => c.children ?? [],
    )[0];
    expect(leaf).toMatchObject({ height: 80, width: 220 });
  });

  it('未折叠时两个组的成员都在，跨组边挂在根上', async () => {
    const { edges, nodes, tree } = fixture();
    passed.length = 0;
    const result = await layoutWithElk(nodes, edges, tree);
    const graph = passed[0];
    expect((graph.edges ?? []).map((e: any) => e.id)).toEqual(['a2->b1']);
    expect(result.nodes.map((n) => n.id).toSorted()).toEqual([
      'a1',
      'a2',
      'b1',
      'b2',
    ]);
    expect(result.groups.every((g) => !g.collapsed)).toBe(true);
    // 组内边挂在组容器上，不重复出现在根上。
    const beta = (graph.children ?? []).find(
      (c: any) => c.id === 'group:group:命名空间-beta',
    );
    expect((beta.edges ?? []).map((e: any) => e.id)).toEqual(['b1->b2']);
    expect(result.edges.map((e) => e.id).toSorted()).toEqual([
      'a1->a2',
      'a2->b1',
      'b1->b2',
    ]);
  });

  it('所有组都折叠时仍出框（否则画布空、点不回展开 = 自锁）', async () => {
    const { edges, nodes, tree } = fixture();
    const result = await layoutWithElk(nodes, edges, tree, {
      collapsedGroups: ['group:命名空间-alpha', 'group:命名空间-beta'],
    });
    expect(result.nodes).toHaveLength(0);
    expect(result.groups.map((g) => g.id).toSorted()).toEqual([
      'group:命名空间-alpha',
      'group:命名空间-beta',
    ]);
    expect(result.groups.every((g) => g.collapsed)).toBe(true);
    expect(result.width).toBeGreaterThan(0);
  });

  it('没有折叠组且没有节点时返回空布局', async () => {
    const { edges, tree } = fixture();
    const result = await layoutWithElk([], edges, tree);
    expect(result).toEqual({
      edges: [],
      groups: [],
      height: 0,
      nodes: [],
      width: 0,
    });
  });
});
