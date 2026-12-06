/**
 * 详情页「关联资源」关系图的节点布局（对齐原版 `RelationGraphCanvas-*.js`）。
 *
 * 原版**不用 ELK 排节点**：elkjs 在原版只参与**画边**（后端 relations 接口返回
 * `edge.data.sections`，由 `ElkEdge` 组件渲染；边的 type 才叫 `elk`）。
 * 节点位置来自手写的「按跳数分列 + 固定尺寸网格」：
 *
 *   B = 220 节点宽 / C = 76 节点高 / F = 80 列间距 / V = 28 行间距 / 每列超 12 个转网格
 *
 *   1. 以当前对象为圆心算**无向**跳数（原版同时走 source/target 两张邻接表），
 *      跳数相同的归为一列；取不到的节点按跳数 0 处理（原版同口径）；
 *   2. 列内按输入顺序排：y = i*(C+V)，列高 = n*C+(n-1)*V；
 *   3. 超过 12 个时按 ceil(sqrt(n)) 栏折成网格（行优先），列宽 = 栏数*B+(栏数-1)*F；
 *   4. 各列垂直居中到最高列：offsetY = (最高列高 - 本列高)/2；
 *   5. 列推进 x += 列宽 + F。
 *
 * 金标准（原版线上实测，Pod `kuboard-go-857ffbb5c9-twgqm`，深度 2）：
 *   Pod(0,156) · ReplicaSet(300,0) · Service(300,104) · ServiceAccount(300,208)
 *   · PersistentVolumeClaim(300,312) · Deployment(600,104) · EndpointSlice(600,208)
 * `__tests__/relationLayout.test.ts` 用这组数字逐点比对。
 */
import type { GraphEdge, GraphNode } from '../resourceMap/graph';

import { hopDistances } from './relationGraph';

/** 节点卡片宽（原版 B）。 */
export const RELATION_NODE_W = 220;
/** 节点卡片高（原版 C）。 */
export const RELATION_NODE_H = 76;
/** 列间距（原版 F）。 */
export const RELATION_COL_GAP = 80;
/** 列内行间距（原版 V）。 */
export const RELATION_ROW_GAP = 28;
/** 单列最多放几个，超过转网格（原版 Ee）。 */
export const RELATION_MAX_PER_COLUMN = 12;

/** 一个已定位的节点。 */
export interface RelationCell {
  h: number;
  id: string;
  w: number;
  x: number;
  y: number;
}

/** 布局结果。 */
export interface RelationLayout {
  cells: RelationCell[];
  /** 画布高（= 最高列列高）。 */
  height: number;
  /** 画布宽（列宽之和 + 列间距，末列后不计间距）。 */
  width: number;
}

/** 一列（或网格栏）内部的相对坐标。 */
function wrapColumn(nodes: GraphNode[]): {
  cells: { id: string; x: number; y: number }[];
  height: number;
  width: number;
} {
  const count = nodes.length;
  if (count <= RELATION_MAX_PER_COLUMN) {
    const cells = nodes.map((node, index) => ({
      id: node.id,
      x: 0,
      y: index * (RELATION_NODE_H + RELATION_ROW_GAP),
    }));
    return {
      cells,
      height: count * RELATION_NODE_H + (count - 1) * RELATION_ROW_GAP,
      width: RELATION_NODE_W,
    };
  }
  // 超过单列上限：折成 ceil(sqrt(n)) 栏的网格（原版同款行优先填充）。
  const band = Math.ceil(Math.sqrt(count));
  const cells = nodes.map((node, index) => ({
    id: node.id,
    x: (index % band) * (RELATION_NODE_W + RELATION_COL_GAP),
    y: Math.floor(index / band) * (RELATION_NODE_H + RELATION_ROW_GAP),
  }));
  const rows = Math.ceil(count / band);
  return {
    cells,
    height: rows * RELATION_NODE_H + (rows - 1) * RELATION_ROW_GAP,
    width: band * RELATION_NODE_W + (band - 1) * RELATION_COL_GAP,
  };
}

/**
 * 按跳数分列布局。
 *
 * @param nodes 参与渲染的节点（顺序即列内顺序，与原版「后端返回顺序」同义）
 * @param edges 参与渲染的边（只用于算跳数）
 * @param anchorId 圆心（原版 currentAnchorUid）
 */
export function layoutRelation(
  nodes: GraphNode[],
  edges: GraphEdge[],
  anchorId: string,
): RelationLayout {
  if (nodes.length === 0) return { cells: [], height: 0, width: 0 };

  const hops = anchorId
    ? hopDistances(edges, anchorId)
    : new Map<string, number>();
  const byHop = new Map<number, GraphNode[]>();
  for (const node of nodes) {
    const hop = hops.get(node.id) ?? 0;
    const bucket = byHop.get(hop);
    if (bucket) bucket.push(node);
    else byHop.set(hop, [node]);
  }

  const columns = [...byHop.keys()]
    .toSorted((a, b) => a - b)
    .map((hop) => wrapColumn(byHop.get(hop) ?? []));
  const tallest = Math.max(
    ...columns.map((column) => column.height),
    RELATION_NODE_H,
  );

  const cells: RelationCell[] = [];
  let cursor = 0;
  for (const column of columns) {
    const offsetY = (tallest - column.height) / 2;
    for (const cell of column.cells) {
      cells.push({
        h: RELATION_NODE_H,
        id: cell.id,
        w: RELATION_NODE_W,
        x: cursor + cell.x,
        y: offsetY + cell.y,
      });
    }
    cursor += column.width + RELATION_COL_GAP;
  }

  return {
    cells,
    height: tallest,
    width: Math.max(cursor - RELATION_COL_GAP, RELATION_NODE_W),
  };
}
