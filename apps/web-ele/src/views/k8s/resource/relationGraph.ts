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

/** 深度可选项（原版面板 1–5）。 */
export const RELATION_DEPTHS = [1, 2, 3, 4, 5] as const;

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
