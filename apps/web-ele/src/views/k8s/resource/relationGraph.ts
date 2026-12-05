/**
 * 关联资源子图的纯函数层（详情页「关联资源」页签用）。
 *
 * 原版对应物：`KbResourceRelationPanel`（关系图 + 深度 1–5 + 关系类别开关）。
 * 本仓没有 relations 后端接口，改为**前端自算**：
 *   · 节点/边来自 `resourceMap` 已有的关系规则（`buildEdges` + `RELATION_RULES`）；
 *   · 这里只做「按类别过滤 + 以某对象为圆心取 depth 跳子图」两件事（可单测）。
 */
import type { GraphEdge, GraphNode } from '../resourceMap/graph';

/** 子图结果。 */
export interface RelationSubset {
  /** 参与渲染的边。 */
  edges: GraphEdge[];
  /** 参与渲染的节点（含圆心）。 */
  nodes: GraphNode[];
}

/** 深度可选项（原版面板 1–5）：单一真相源在 relationDepth.ts，这里只做转出。 */
export { RELATION_DEPTHS } from './relationDepth';

/** 按关系类别过滤边。 */
export function filterByCategories(
  edges: GraphEdge[],
  enabled: readonly string[],
): GraphEdge[] {
  const set = new Set(enabled);
  return edges.filter((e) => set.has(e.category));
}

/**
 * 无向邻接表。
 *
 * 边按**无向**处理：owner 边方向是父→子，但从 Pod 出发必须能走到它所属的
 * Deployment，否则「关联资源」只会出现在子对象方向。
 */
function undirectedAdjacency(edges: GraphEdge[]): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  const link = (from: string, to: string) => {
    const list = adjacency.get(from);
    if (list) list.push(to);
    else adjacency.set(from, [to]);
  };
  for (const edge of edges) {
    link(edge.source, edge.target);
    link(edge.target, edge.source);
  }
  return adjacency;
}

/**
 * 以 `focusId` 为圆心，取 depth 跳以内的子图。
 *
 * 圆心不在节点集合里（例如该 kind 没被取数）时返回空子图，调用方据此提示。
 */
export function subgraphAround(
  nodes: GraphNode[],
  edges: GraphEdge[],
  focusId: string,
  depth: number,
): RelationSubset {
  if (!focusId) return { edges: [], nodes: [] };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (!byId.has(focusId)) return { edges: [], nodes: [] };

  const adjacency = undirectedAdjacency(edges);
  const keep = new Set<string>([focusId]);
  let frontier = [focusId];
  for (let hop = 0; hop < depth; hop += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (keep.has(neighbor) || !byId.has(neighbor)) continue;
        keep.add(neighbor);
        next.push(neighbor);
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }

  return {
    edges: edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
    nodes: nodes.filter((n) => keep.has(n.id)),
  };
}

/** 每个节点到圆心的跳数（图上标注「第几跳」用）。 */
export function hopDistances(
  edges: GraphEdge[],
  focusId: string,
): Map<string, number> {
  const adjacency = undirectedAdjacency(edges);
  const dist = new Map<string, number>([[focusId, 0]]);
  let frontier = [focusId];
  let hop = 0;
  while (frontier.length > 0) {
    hop += 1;
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (dist.has(neighbor)) continue;
        dist.set(neighbor, hop);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return dist;
}

/**
 * 多锚点、带「相邻层边」约束的子图（等价原版 `Jt`）。
 *
 * 与原版的三处同口径：
 *   1. 锚点是**集合**（原版 `Jt(nodes, edges, anchors, depth)` 的签名）：关系图组件
 *      实测只传当前对象一个 —— 原版 Pod 深度 2 的 7 个节点正好等于单锚点 2 跳；
 *   2. 距离用无向 BFS；
 *   3. **只保留两端层差为 1 的边**（原版 `Math.abs(depth(source)-depth(target)) === 1`），
 *      同层边丢弃 —— 否则同一层的兄弟对象会被画成一堆横线。
 */
export function subgraphAroundAnchors(
  nodes: GraphNode[],
  edges: GraphEdge[],
  anchors: readonly string[],
  depth: number,
): RelationSubset {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const dist = new Map<string, number>();
  let frontier: string[] = [];
  for (const anchor of anchors) {
    if (!anchor || !byId.has(anchor) || dist.has(anchor)) continue;
    dist.set(anchor, 0);
    frontier.push(anchor);
  }
  if (frontier.length === 0) return { edges: [], nodes: [] };

  const adjacency = undirectedAdjacency(edges);
  for (let hop = 0; hop < depth; hop += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (dist.has(neighbor) || !byId.has(neighbor)) continue;
        dist.set(neighbor, hop + 1);
        next.push(neighbor);
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }

  const keptEdges = edges.filter((edge) => {
    const from = dist.get(edge.source);
    const to = dist.get(edge.target);
    if (from === undefined || to === undefined) return false;
    return Math.abs(from - to) === 1;
  });
  return {
    edges: keptEdges,
    nodes: nodes.filter((node) => dist.has(node.id)),
  };
}
