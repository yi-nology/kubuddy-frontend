import type { GraphEdge, GraphNode } from '../graph';

import { describe, expect, it, vi } from 'vitest';

import { groupByNamespace } from '../graph';
import { layoutWithElk } from '../layout-elk';

/**
 * 画布布局的契约（对齐原版 GraphCanvas-*.js 的 H()/Ce()）。
 *
 * 原版口径：
 *   1. **组 = 带 nodes 的节点**：命名空间组里再放连通分量组（cc:*），组里才是对象；
 *   2. **折叠组**交给 ELK 的是空容器 + 固定尺寸（原版 360×60），成员不进根图；
 *   3. **边只挂在连通分量组上**（原版命名空间组不带 edges ⇒ 根上也没有边）；
 *   4. 摊平后组容器如实带回 collapsed / count（直接子节点数）/ chips。
 *
 * 这里用假 ELK 替掉真实布局，只验证我们这一侧的契约；ELK 真布局由线上对拍取证。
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

/** 假 ELK：按层级摆位置（容器内竖排），只为跑通摊平。 */
function fakeLayout(graph: any) {
  const abs = new Map<string, { h: number; w: number; x: number; y: number }>();

  const place = (owner: any, dx: number, dy: number) => {
    let cursor = 40;
    let maxRight = 0;
    let maxBottom = 0;
    for (const child of owner.children ?? []) {
      const children = child.children ?? [];
      if (children.length > 0) {
        let height = 44;
        children.forEach((leaf: any, i: number) => {
          leaf.x = 14;
          leaf.y = 30 + i * (Number(leaf.height ?? 80) + 10);
          height = Math.max(height, leaf.y + Number(leaf.height ?? 80) + 14);
        });
        child.width = 240;
        child.height = height;
      } else {
        child.width ??= 260;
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
        x: child.x + dx,
        y: child.y + dy,
      });
      if (children.length > 0) {
        for (const leaf of children) {
          abs.set(leaf.id, {
            h: Number(leaf.height ?? 80),
            w: Number(leaf.width ?? 260),
            x: child.x + leaf.x + dx,
            y: child.y + leaf.y + dy,
          });
        }
        place(child, child.x + dx, child.y + dy);
      }
    }
    owner.width = maxRight + 20;
    owner.height = maxBottom + 20;
  };

  place(graph, 0, 0);

  // 边段落相对**所在容器**的原点（摊平时再加容器偏移）。
  const attach = (owner: any, dx: number, dy: number) => {
    for (const e of owner.edges ?? []) {
      const from = abs.get(e.sources?.[0]);
      const to = abs.get(e.targets?.[0]);
      if (!from || !to) continue;
      e.sections = [
        {
          endPoint: {
            x: to.x - dx + to.w / 2,
            y: to.y - dy + to.h / 2,
          },
          startPoint: {
            x: from.x - dx + from.w / 2,
            y: from.y - dy + from.h / 2,
          },
        },
      ];
    }
    for (const child of owner.children ?? []) {
      attach(child, (child.x ?? 0) + dx, (child.y ?? 0) + dy);
    }
  };
  attach(graph, 0, 0);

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

/** 嵌套夹具：一个命名空间里 2 个对象成连通分量 + 1 个散对象。 */
function nestedFixture() {
  const nodes = [
    node('a1', 'Pod', 'web-1', 'alpha'),
    node('a2', 'Service', 'web', 'alpha'),
    node('a3', 'ConfigMap', 'web-env', 'alpha'),
  ];
  const edges = [edge('a1', 'a2')];
  return { edges, nodes, tree: groupByNamespace(nodes, edges) };
}

describe('eLK 布局：嵌套分组与折叠（对齐原版 H()/Ce()）', () => {
  it('折叠组交给 ELK 的是空容器 + 固定尺寸，成员不进根图', async () => {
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
    // 原版折叠组：固定 360×60 + rectpacking（不展开成员）。
    expect(alpha.width).toBe(360);
    expect(alpha.height).toBe(60);
    expect(alpha.layoutOptions?.['elk.algorithm']).toBe('rectpacking');
    // 折叠组的成员一个都不许落成顶层散节点。
    const rootLeafIds = (graph.children ?? [])
      .filter((c: any) => !c.children)
      .map((c: any) => c.id);
    expect(rootLeafIds).not.toContain('a1');
    expect(rootLeafIds).not.toContain('a2');
  });

  it('摊平后折叠组带回 collapsed / count / chips，成员不出现在 nodes 里', async () => {
    const { edges, nodes, tree } = fixture();
    const result = await layoutWithElk(nodes, edges, tree, {
      collapsedGroups: ['group:命名空间-alpha'],
    });
    const alpha = result.groups.find((g) => g.id === 'group:命名空间-alpha');
    const beta = result.groups.find((g) => g.id === 'group:命名空间-beta');
    expect(alpha).toMatchObject({ collapsed: true, count: 2, h: 60, w: 360 });
    expect(beta).toMatchObject({ collapsed: false, count: 2 });
    // 折叠态 chips：直接子节点的 Kind（数量降序）。
    expect(alpha?.chips).toEqual([
      { count: 1, kind: 'Pod' },
      { count: 1, kind: 'Service' },
    ]);
    expect(
      result.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['b1', 'b2']);
  });

  it('容器宽高比透传给 elk.aspectRatio（对齐原版 ResizeObserver）', async () => {
    const { edges, nodes, tree } = fixture();
    passed.length = 0;
    await layoutWithElk(nodes, edges, tree, { aspectRatio: 1.9 });
    const graph = passed[0];
    expect(graph.layoutOptions?.['elk.aspectRatio']).toBe('1.9');
  });

  it('对象节点尺寸对齐原版 260×80', async () => {
    const { edges, nodes, tree } = fixture();
    passed.length = 0;
    await layoutWithElk(nodes, edges, tree);
    const graph = passed[0];
    const leaf = (graph.children ?? []).flatMap(
      (c: any) => c.children ?? [],
    )[0];
    expect(leaf).toMatchObject({ height: 80, width: 260 });
  });

  it('根上不挂跨组边（原版命名空间组不带 edges）', async () => {
    const { edges, nodes, tree } = fixture();
    passed.length = 0;
    const result = await layoutWithElk(nodes, edges, tree);
    const graph = passed[0];
    expect((graph.edges ?? []).map((e: any) => e.id)).toEqual([]);
    expect(
      result.nodes
        .map((n) => n.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['a1', 'a2', 'b1', 'b2']);
    expect(result.groups.every((g) => !g.collapsed)).toBe(true);
    // 原版：命名空间组**不带 edges**（只有连通分量组带）⇒ 组内边也不声明。
    const beta = (graph.children ?? []).find(
      (c: any) => c.id === 'group:group:命名空间-beta',
    );
    expect((beta.edges ?? []).map((e: any) => e.id)).toEqual([]);
  });

  it('命名空间组内嵌套连通分量组，徽标=直接子节点数', async () => {
    const { edges, nodes, tree } = nestedFixture();
    const result = await layoutWithElk(nodes, edges, tree);
    const ns = result.groups.find((g) => g.id === 'group:命名空间-alpha');
    const cc = result.groups.find((g) => g.id.startsWith('cc:'));
    expect(ns).toBeTruthy();
    expect(cc).toBeTruthy();
    // 命名空间组的子节点 = [连通分量组, 散对象] ⇒ 徽标 2。
    expect(ns?.count).toBe(2);
    expect(ns?.depth).toBe(0);
    // 连通分量组的子节点 = 2 个对象 ⇒ 徽标 2，且是命名空间组的子组。
    expect(cc?.count).toBe(2);
    expect(cc?.depth).toBe(1);
    expect(cc?.parentId).toBe('group:命名空间-alpha');
    expect(cc?.isCc).toBe(true);
    // chips 只算直接子节点的 Kind。
    expect(cc?.chips).toEqual([
      { count: 1, kind: 'Pod' },
      { count: 1, kind: 'Service' },
    ]);
    // 连通分量组带边 ⇒ 用 layered 布局；边挂在分量组上。
    const ccContainer = result.groups.find((g) => g.id.startsWith('cc:'));
    expect(ccContainer).toBeTruthy();
  });

  it('所有组都折叠时仍出框（否则画布空、点不回展开 = 自锁）', async () => {
    const { edges, nodes, tree } = fixture();
    const result = await layoutWithElk(nodes, edges, tree, {
      collapsedGroups: ['group:命名空间-alpha', 'group:命名空间-beta'],
    });
    expect(result.nodes).toHaveLength(0);
    expect(
      result.groups
        .map((g) => g.id)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['group:命名空间-alpha', 'group:命名空间-beta']);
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
