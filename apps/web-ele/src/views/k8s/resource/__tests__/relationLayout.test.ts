import type { GraphEdge, GraphNode } from '../../resourceMap/graph';

import { describe, expect, it } from 'vitest';

import {
  layoutRelation,
  RELATION_COL_GAP,
  RELATION_MAX_PER_COLUMN,
  RELATION_NODE_H,
  RELATION_NODE_W,
  RELATION_ROW_GAP,
} from '../relationLayout';

/**
 * 取不到就抛错 —— 替掉非空断言 `!`。
 *
 * 断言失败语义与 `x!` 一致（都是抛异常中止用例），但错误信息可读，
 * 且不违反 oxlint 的 typescript/no-non-null-assertion 规则。
 */
function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`not found: ${what}`);
  return value;
}

/**
 * 金标准：原版 `RelationGraphCanvas` 线上实测坐标。
 *
 * 采集口径（2026-12-06）：http://kb-orig…/k8s/a2os0vi1dzwg/api/v1/namespaces/kuboard/
 * pods/kuboard-go-857ffbb5c9-twgqm?kb-tab-name=relation，节点 220×76，深度 2，
 * 从 `.vue-flow__node` 的 `style.transform: translate(Xpx, Ypx)` 读的**布局坐标**
 * （不是屏幕坐标，viewport 缩放不影响它）。
 */

function node(id: string, kind: string, name: string): GraphNode {
  return {
    clusterId: 'c1',
    id,
    kind,
    kubeObject: { kind, metadata: { name, namespace: 'kuboard', uid: id } },
    label: name,
    namespace: 'kuboard',
    sourceId: kind.toLowerCase(),
    subtitle: `${kind} / kuboard`,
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

/** 原版的 7 个节点，**顺序即原版返回顺序**（列内顺序由它决定）。 */
const ORIGINAL_NODES = [
  node('pod', 'Pod', 'kuboard-go-857ffbb5c9-twgqm'),
  node('rs', 'ReplicaSet', 'kuboard-go-857ffbb5c9'),
  node('dep', 'Deployment', 'kuboard-go'),
  node('svc', 'Service', 'kuboard'),
  node('eps', 'EndpointSlice', 'kuboard-v4m7p'),
  node('sa', 'ServiceAccount', 'default'),
  node('pvc', 'PersistentVolumeClaim', 'kuboard-app'),
];

/** 跳数：pod 0；rs/svc/sa/pvc 1；dep（经 rs）、eps（经 svc）2。 */
const ORIGINAL_EDGES = [
  edge('rs', 'pod'),
  edge('dep', 'rs'),
  edge('svc', 'pod'),
  edge('eps', 'svc'),
  edge('sa', 'pod'),
  edge('pvc', 'pod'),
];

/** 原版实测坐标（逐点）。 */
const ORIGINAL_XY: Record<string, [number, number]> = {
  dep: [600, 104],
  eps: [600, 208],
  pod: [0, 156],
  pvc: [300, 312],
  rs: [300, 0],
  sa: [300, 208],
  svc: [300, 104],
};

describe('关系图布局：对齐原版 RelationGraphCanvas（跳数分列 + 固定网格）', () => {
  it('同一个 Pod 的 7 个关联节点与原版逐点坐标一致', () => {
    const result = layoutRelation(ORIGINAL_NODES, ORIGINAL_EDGES, 'pod');
    const actual = Object.fromEntries(
      result.cells.map((cell) => [cell.id, [cell.x, cell.y]]),
    );
    expect(actual).toEqual(ORIGINAL_XY);
  });

  it('节点尺寸与画布尺寸用原版常数（220×76 / 列距 300 / 行距 104）', () => {
    const result = layoutRelation(ORIGINAL_NODES, ORIGINAL_EDGES, 'pod');
    for (const cell of result.cells) {
      expect([cell.w, cell.h]).toEqual([RELATION_NODE_W, RELATION_NODE_H]);
    }
    // 三列：220*3 + 80*2 = 820；最高列 4 个节点：76*4 + 28*3 = 388。
    expect(result.width).toBe(820);
    expect(result.height).toBe(388);
    expect(RELATION_NODE_W + RELATION_COL_GAP).toBe(300);
    expect(RELATION_NODE_H + RELATION_ROW_GAP).toBe(104);
  });

  it('各列垂直居中到最高列', () => {
    const result = layoutRelation(ORIGINAL_NODES, ORIGINAL_EDGES, 'pod');
    const cell = (id: string) =>
      must(
        result.cells.find((c) => c.id === id),
        `cell ${id}`,
      );
    // 最高列高 388：单节点列（1*76）居中 offset = (388-76)/2 = 156。
    expect(cell('pod').y).toBe(156);
    // 两节点列（2*76+28 = 180）居中 offset = (388-180)/2 = 104。
    expect(cell('dep').y).toBe(104);
    expect(cell('eps').y).toBe(208);
  });

  it('跳数相同的节点落同一列，列内按输入顺序排', () => {
    const result = layoutRelation(ORIGINAL_NODES, ORIGINAL_EDGES, 'pod');
    const column = result.cells
      .filter((cell) => cell.x === 300)
      .toSorted((a, b) => a.y - b.y)
      .map((cell) => cell.id);
    expect(column).toEqual(['rs', 'svc', 'sa', 'pvc']);
  });

  it(`单列超过 ${RELATION_MAX_PER_COLUMN} 个时折成网格（行优先）`, () => {
    const many = Array.from({ length: 13 }, (_, index) =>
      node(`n${index}`, 'ReplicaSet', `rs-${index}`),
    );
    const edges = many.map((item) => edge('pod', item.id));
    const nodes = [node('pod', 'Pod', 'focus'), ...many];
    const result = layoutRelation(nodes, edges, 'pod');
    // 首列是圆心（1 个节点），第二「列」是 13 个节点折成的网格：
    // ceil(sqrt(13)) = 4 栏 ⇒ 每行 4 个，第 0/4/8/12 个在第 1 栏。
    const base = RELATION_NODE_W + RELATION_COL_GAP; // 圆心列宽 + 列间距 = 300
    const pitch = RELATION_NODE_W + RELATION_COL_GAP; // 网格内栏距 = 300
    const rowPitch = RELATION_NODE_H + RELATION_ROW_GAP; // 行距 = 104
    const at = (id: string) =>
      must(
        result.cells.find((c) => c.id === id),
        `cell ${id}`,
      );
    expect([at('n0').x, at('n0').y]).toEqual([base, 0]);
    expect([at('n1').x, at('n1').y]).toEqual([base + pitch, 0]);
    expect([at('n4').x, at('n4').y]).toEqual([base, rowPitch]);
    expect([at('n12').x, at('n12').y]).toEqual([base, rowPitch * 3]);
  });

  it('同一列内相邻节点的 y 差为 104（原版 C+V）', () => {
    const result = layoutRelation(ORIGINAL_NODES, ORIGINAL_EDGES, 'pod');
    const column = result.cells
      .filter((cell) => cell.x === 300)
      .toSorted((a, b) => a.y - b.y);
    for (let index = 1; index < column.length; index += 1) {
      expect(
        must(column[index], `column[${index}]`).y -
          must(column[index - 1], `column[${index - 1}]`).y,
      ).toBe(104);
    }
  });

  it('不连通的节点按跳数 0 归到首列（原版同口径）', () => {
    const nodes = [
      node('pod', 'Pod', 'focus'),
      node('lonely', 'Secret', 'orphan'),
    ];
    const result = layoutRelation(nodes, [], 'pod');
    const lonely = must(
      result.cells.find((cell) => cell.id === 'lonely'),
      'cell lonely',
    );
    expect(lonely.x).toBe(0);
  });

  it('没有节点时返回空布局', () => {
    expect(layoutRelation([], [], 'pod')).toEqual({
      cells: [],
      height: 0,
      width: 0,
    });
  });
});
