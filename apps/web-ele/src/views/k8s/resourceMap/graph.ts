import type { RelationRule } from './relations';

/**
 * 资源全景图的图谱引擎（纯 TS，不依赖任何框架，可被单测/复用）。
 *
 * 组装链路：
 *   1. toNode()          —— 缓存项 → 节点（id/label/kind/namespace…）
 *   2. buildEdges()      —— 按关系规则表建边（owner 走 ownerReferences，其余走 predicate）
 *   3. groupByNamespace()—— 按命名空间分组（组内再拆「连通分量」）
 *   4. layoutGraph()     —— 分层 + 重心法排序 → SVG 画布坐标（含边的贝塞尔路径）
 *
 * 规则表见 ./relations.ts。
 */
import {
  isOwnerRule,
  kindWeight,
  ownerUids,
  RELATION_RULES,
  relationIndexOf,
} from './relations';

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

/** 图谱节点（对象节点 / 分组节点）。 */
export interface GraphNode {
  /** 节点 id（K8s uid）。 */
  id: string;
  /** 显示名。 */
  label: string;
  /** 副标题（Kind / 命名空间）。 */
  subtitle: string;
  /** K8s Kind。 */
  kind: string;
  /** 命名空间（集群级资源为空串）。 */
  namespace: string;
  /** 展示权重（越大越优先作为代表节点）。 */
  weight: number;
  /** 原始 K8s 对象。 */
  kubeObject: any;
  /** 来源资源名（pods / deployments / …）。 */
  sourceId: string;
  /** 所属集群 uid。 */
  clusterId: string;
  /** 分组节点的孩子（对象节点或连通分量节点）。 */
  nodes?: GraphNode[];
  /** 连通分量节点的边。 */
  edges?: GraphEdge[];
  /** 是否折叠。 */
  collapsed?: boolean;
  /** 分组副标题（命名空间 / 连通子图）。 */
  groupSubtitle?: string;
}

/** 图谱边。 */
export interface GraphEdge {
  /** 边 id（source->target）。 */
  id: string;
  /** 起点节点 id。 */
  source: string;
  /** 终点节点 id。 */
  target: string;
  /** 边标签（关系说明）。 */
  label: string;
  /** 关系类别（owner/selector/…）。 */
  category: string;
}

/** 已定位的节点（SVG 坐标）。 */
export interface PositionedNode {
  /** 节点 id。 */
  id: string;
  /** 左上角 x。 */
  x: number;
  /** 左上角 y。 */
  y: number;
  /** 宽。 */
  w: number;
  /** 高。 */
  h: number;
  /** 所属层（列）。 */
  layer: number;
  /** 配色分组。 */
  tone: string;
  /** 原始节点。 */
  node: GraphNode;
}

/** 已定位的边（SVG 坐标）。 */
export interface PositionedEdge extends GraphEdge {
  /** SVG path 的 d。 */
  d: string;
  /** 标签锚点 x。 */
  labelX: number;
  /** 标签锚点 y。 */
  labelY: number;
}

/** 画布布局结果。 */
export interface GraphLayout {
  /** 已定位节点。 */
  nodes: PositionedNode[];
  /** 已定位边。 */
  edges: PositionedEdge[];
  /** 画布宽。 */
  width: number;
  /** 画布高。 */
  height: number;
}

/** 布局参数。 */
export interface LayoutOptions {
  /** 节点宽。 */
  nodeWidth?: number;
  /** 节点高。 */
  nodeHeight?: number;
  /** 列间距。 */
  gapX?: number;
  /** 行间距。 */
  gapY?: number;
  /** 画布留白。 */
  margin?: number;
}

/** 数据源（一种 K8s 资源类型）。 */
export interface DataSource {
  /** apiGroup（核心组为空串）。 */
  apiGroup: string;
  /** 资源名（pods / deployments / …）。 */
  resource: string;
  /** apiVersion（直连兜底时用）。 */
  apiVersion: string;
  /** 中文名。 */
  label: string;
  /** 是否命名空间级。 */
  namespaced: boolean;
  /** 是否默认勾选。 */
  defaultChecked: boolean;
}

/* ------------------------------------------------------------------ */
/* 数据源                                                              */
/* ------------------------------------------------------------------ */

/**
 * 可选数据源。
 *
 * 前 10 个是旧前端默认启用的源；其余为可选补充（默认不勾选）。
 */
export const DATA_SOURCES: DataSource[] = [
  {
    apiGroup: '',
    apiVersion: 'v1',
    defaultChecked: true,
    label: 'Pod',
    namespaced: true,
    resource: 'pods',
  },
  {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    defaultChecked: true,
    label: 'Deployment',
    namespaced: true,
    resource: 'deployments',
  },
  {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    defaultChecked: true,
    label: 'StatefulSet',
    namespaced: true,
    resource: 'statefulsets',
  },
  {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    defaultChecked: true,
    label: 'DaemonSet',
    namespaced: true,
    resource: 'daemonsets',
  },
  {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    defaultChecked: true,
    label: 'ReplicaSet',
    namespaced: true,
    resource: 'replicasets',
  },
  {
    apiGroup: '',
    apiVersion: 'v1',
    defaultChecked: true,
    label: 'PersistentVolumeClaim',
    namespaced: true,
    resource: 'persistentvolumeclaims',
  },
  {
    apiGroup: '',
    apiVersion: 'v1',
    defaultChecked: true,
    label: 'Service',
    namespaced: true,
    resource: 'services',
  },
  {
    apiGroup: 'networking.k8s.io',
    apiVersion: 'networking.k8s.io/v1',
    defaultChecked: true,
    label: 'Ingress',
    namespaced: true,
    resource: 'ingresses',
  },
  {
    apiGroup: '',
    apiVersion: 'v1',
    defaultChecked: true,
    label: 'ConfigMap',
    namespaced: true,
    resource: 'configmaps',
  },
  {
    apiGroup: '',
    apiVersion: 'v1',
    defaultChecked: true,
    label: 'Secret',
    namespaced: true,
    resource: 'secrets',
  },
  {
    apiGroup: '',
    apiVersion: 'v1',
    defaultChecked: false,
    label: 'ServiceAccount',
    namespaced: true,
    resource: 'serviceaccounts',
  },
  {
    apiGroup: 'batch',
    apiVersion: 'batch/v1',
    defaultChecked: false,
    label: 'Job',
    namespaced: true,
    resource: 'jobs',
  },
  {
    apiGroup: 'batch',
    apiVersion: 'batch/v1',
    defaultChecked: false,
    label: 'CronJob',
    namespaced: true,
    resource: 'cronjobs',
  },
  {
    apiGroup: '',
    apiVersion: 'v1',
    defaultChecked: false,
    label: 'PersistentVolume',
    namespaced: false,
    resource: 'persistentvolumes',
  },
  {
    apiGroup: 'autoscaling',
    apiVersion: 'autoscaling/v2',
    defaultChecked: false,
    label: 'HorizontalPodAutoscaler',
    namespaced: true,
    resource: 'horizontalpodautoscalers',
  },
  {
    apiGroup: 'networking.k8s.io',
    apiVersion: 'networking.k8s.io/v1',
    defaultChecked: false,
    label: 'NetworkPolicy',
    namespaced: true,
    resource: 'networkpolicies',
  },
  {
    apiGroup: 'rbac.authorization.k8s.io',
    apiVersion: 'rbac.authorization.k8s.io/v1',
    defaultChecked: false,
    label: 'RoleBinding',
    namespaced: true,
    resource: 'rolebindings',
  },
  {
    apiGroup: 'rbac.authorization.k8s.io',
    apiVersion: 'rbac.authorization.k8s.io/v1',
    defaultChecked: false,
    label: 'ClusterRoleBinding',
    namespaced: false,
    resource: 'clusterrolebindings',
  },
];

/** 默认勾选的数据源（资源名）。 */
export function defaultSourceIds(): string[] {
  return DATA_SOURCES.filter((s) => s.defaultChecked).map((s) => s.resource);
}

/* ------------------------------------------------------------------ */
/* 节点 / 边构建                                                        */
/* ------------------------------------------------------------------ */

/** 缓存项 → 节点。 */
export function toNode(
  item: any,
  sourceId: string,
  clusterId: string,
): GraphNode | null {
  // 缓存项 / 直连项的 K8s 对象都在 data 字段里（不是顶层 metadata）。
  const data = item?.data ?? item ?? {};
  const meta = data?.metadata ?? {};
  const kind = data?.kind || 'Unknown';
  const namespace = meta.namespace || '';
  const id = meta.uid || item?.id;
  if (!id) return null;
  return {
    clusterId,
    id: String(id),
    kind,
    kubeObject: data,
    label: meta.name || 'unknown',
    namespace,
    sourceId,
    subtitle: namespace ? `${kind} / ${namespace}` : kind,
    weight: kindWeight(kind),
  };
}

function sameCluster(a: GraphNode, b: GraphNode): boolean {
  if (!a.clusterId || !b.clusterId) return true;
  return a.clusterId === b.clusterId;
}

function sameNamespace(a: GraphNode, b: GraphNode): boolean {
  if (!a.namespace || !b.namespace) return true;
  return a.namespace === b.namespace;
}

/** 谓词异常时按「不成立」处理，避免一条脏数据打断整张图。 */
function safePredicate(rule: RelationRule, s: any, e: any): boolean {
  try {
    return !!rule.predicate(s, e);
  } catch {
    return false;
  }
}

/**
 * 建边。
 *
 * · owner 类规则（label === 'owner' 且无 toSource）走 ownerReferences 的 uid 索引，
 *   并允许跨命名空间；
 * · 其余规则按命名空间分桶配对（同名空间 + 集群级对象），
 *   避免 O(n²) 全表扫描。
 */
export function buildEdges(
  nodes: GraphNode[],
  rules: RelationRule[] = RELATION_RULES,
  options: BuildEdgesOptions = {},
): GraphEdge[] {
  const useIndex = options.useIndex !== false;
  const bySource = new Map<string, GraphNode[]>();
  const byId = new Map<string, GraphNode>();
  for (const n of nodes) {
    const key = n.sourceId || 'unknown';
    let bucket = bySource.get(key);
    if (!bucket) {
      bucket = [];
      bySource.set(key, bucket);
    }
    bucket.push(n);
    byId.set(n.id, n);
  }

  const edges: GraphEdge[] = [];
  const seen = new Set<string>();

  const push = (s: GraphNode, t: GraphNode, rule: RelationRule) => {
    if (s.id === t.id) return;
    const id = `${s.id}->${t.id}`;
    if (seen.has(id)) return;
    seen.add(id);
    edges.push({
      category: rule.category,
      id,
      label:
        typeof rule.label === 'function'
          ? rule.label(s.kubeObject, t.kubeObject)
          : rule.label,
      source: s.id,
      target: t.id,
    });
  };

  for (const rule of rules) {
    const from = bySource.get(rule.fromSource);
    if (!from || from.length === 0) continue;

    // owner 规则：ownerReferences 的 uid → 目标节点
    if (isOwnerRule(rule)) {
      for (const p of from) {
        for (const uid of ownerUids(p.kubeObject)) {
          const v = byId.get(uid);
          if (!v || !sameCluster(p, v)) continue;
          if (!safePredicate(rule, p.kubeObject, v.kubeObject)) continue;
          push(p, v, rule);
        }
      }
      continue;
    }

    // 其余规则：优先走「半连接索引」（按名字引用），否则按命名空间分桶全量扫描
    const targets = rule.toSource ? (bySource.get(rule.toSource) ?? []) : nodes;
    if (targets.length === 0) continue;

    const index = useIndex
      ? relationIndexOf(rule.fromSource, rule.toSource)
      : undefined;
    if (index) {
      // 目标对象按「登记的键」建哈希索引；不按命名空间分桶 ⇒ 候选更宽，
      // 但命名空间仍由 sameNamespace 复核 ⇒ 与全量扫描逐条一致。
      const targetIndex = new Map<string, GraphNode[]>();
      for (const t of targets) {
        for (const k of index.targetKeys(t.kubeObject)) {
          const bucket = targetIndex.get(k);
          if (bucket) bucket.push(t);
          else targetIndex.set(k, [t]);
        }
      }
      for (const p of from) {
        for (const k of index.sourceKeys(p.kubeObject)) {
          const candidates = targetIndex.get(k);
          if (!candidates) continue;
          for (const d of candidates) {
            if (p.id === d.id || !sameCluster(p, d)) continue;
            if (!sameNamespace(p, d)) continue;
            if (!safePredicate(rule, p.kubeObject, d.kubeObject)) continue;
            push(p, d, rule);
          }
        }
      }
      continue;
    }

    const buckets = new Map<string, GraphNode[]>();
    for (const t of targets) {
      const key = t.namespace || '';
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = [];
        buckets.set(key, bucket);
      }
      bucket.push(t);
    }
    const clusterScoped = buckets.get('') ?? [];

    for (const p of from) {
      const sameNs = buckets.get(p.namespace || '') ?? [];
      const candidates = p.namespace ? [...sameNs, ...clusterScoped] : targets;
      for (const d of candidates) {
        if (p.id === d.id || !sameCluster(p, d)) continue;
        if (!sameNamespace(p, d)) continue;
        if (!safePredicate(rule, p.kubeObject, d.kubeObject)) continue;
        push(p, d, rule);
      }
    }
  }

  return edges;
}

/** 连通分量（无向遍历 + 出入边）。 */
export function connectedComponents(
  nodes: GraphNode[],
  edges: GraphEdge[],
): Array<{ edges: GraphEdge[]; nodes: GraphNode[] }> {
  if (edges.length === 0) return nodes.map((n) => ({ edges: [], nodes: [n] }));

  const out = new Map<string, GraphEdge[]>();
  const inc = new Map<string, GraphEdge[]>();
  for (const e of edges) {
    let outList = out.get(e.source);
    if (!outList) {
      outList = [];
      out.set(e.source, outList);
    }
    outList.push(e);
    let inList = inc.get(e.target);
    if (!inList) {
      inList = [];
      inc.set(e.target, inList);
    }
    inList.push(e);
  }

  const byId = new Map<string, GraphNode>();
  for (const n of nodes) byId.set(n.id, n);

  const visited = new Set<string>();
  const usedEdges = new Set<string>();
  const result: Array<{ edges: GraphEdge[]; nodes: GraphNode[] }> = [];

  const walk = (id: string, acc: GraphNode[], accEdges: GraphEdge[]) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = byId.get(id);
    if (node) acc.push(node);
    for (const e of out.get(id) ?? []) {
      if (!usedEdges.has(e.id)) {
        usedEdges.add(e.id);
        accEdges.push(e);
      }
      walk(e.target, acc, accEdges);
    }
    for (const e of inc.get(id) ?? []) {
      if (!usedEdges.has(e.id)) {
        usedEdges.add(e.id);
        accEdges.push(e);
      }
      walk(e.source, acc, accEdges);
    }
  };

  for (const n of nodes) {
    if (visited.has(n.id)) continue;
    const acc: GraphNode[] = [];
    const accEdges: GraphEdge[] = [];
    walk(n.id, acc, accEdges);
    result.push({ edges: accEdges, nodes: acc });
  }
  return result;
}

/** 代表节点（权重最高者；同权重保持输入顺序）。 */
function representative(nodes: GraphNode[]): GraphNode | undefined {
  const first = nodes[0];
  if (!first) return undefined;
  let best = first;
  let w = best.weight ?? 500;
  for (const n of nodes.slice(1)) {
    const nw = n.weight ?? 500;
    if (nw > w) {
      w = nw;
      best = n;
    }
  }
  return best;
}

/** 顶层（组 + 未分组对象）排序：有权重的连通分量优先，其次按 Kind 权重降序。 */
function sortTree(nodes: GraphNode[]): GraphNode[] {
  const key = (n: GraphNode) =>
    (n.weight ?? 500) + (n.nodes && n.edges && n.edges.length > 0 ? 10_000 : 0);
  nodes.sort((a, b) => key(b) - key(a));
  for (const n of nodes) {
    if (n.nodes) sortTree(n.nodes);
  }
  return nodes;
}

/**
 * 按命名空间分组，组内再拆「连通分量」。
 *
 * · 命名空间组：label = 命名空间名，副标题 = 「命名空间」；
 * · 连通分量组：label = 代表对象名，副标题 = 「连通子图 (N 个资源)」；
 * · 集群级对象（无命名空间）直接挂在顶层。
 */
export function groupByNamespace(
  nodes: GraphNode[],
  edges: GraphEdge[],
): GraphNode[] {
  const groups = new Map<string, GraphNode[]>();
  for (const n of nodes) {
    const key = n.namespace || '__ungrouped__';
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
    }
    bucket.push(n);
  }

  const out: GraphNode[] = [];
  for (const [ns, members] of groups) {
    if (ns === '__ungrouped__') {
      out.push(...members);
      continue;
    }

    const memberIds = new Set(members.map((m) => m.id));
    const inner = edges.filter(
      (e) => memberIds.has(e.source) && memberIds.has(e.target),
    );

    let children: GraphNode[] = members;
    if (members.length > 1 && inner.length > 0) {
      const comps = connectedComponents(members, inner);
      if (comps.length > 1) {
        children = comps.map((comp) => {
          const only = comp.nodes[0];
          if (comp.nodes.length === 1 && only) return only;
          const rep = representative(comp.nodes);
          const compId = `cc:${rep?.namespace ?? ns}:${rep?.id ?? 'unknown'}`;
          const subtitle = `连通子图 (${comp.nodes.length} 个资源)`;
          return {
            clusterId: rep?.clusterId ?? '',
            edges: comp.edges,
            groupSubtitle: subtitle,
            id: compId,
            kind: rep?.kind ?? '',
            kubeObject: rep?.kubeObject,
            label: rep?.label ?? '连通子图',
            namespace: rep?.namespace ?? ns,
            nodes: comp.nodes.toSorted(
              (a, b) => (b.weight ?? 500) - (a.weight ?? 500),
            ),
            sourceId: rep?.sourceId ?? '',
            subtitle,
            weight: 500,
          } as GraphNode;
        });
      }
    }

    out.push({
      clusterId: members[0]?.clusterId ?? '',
      groupSubtitle: '命名空间',
      id: `group:namespace-${ns}`,
      kind: '',
      kubeObject: representative(members)?.kubeObject,
      label: ns,
      namespace: ns,
      nodes: children,
      sourceId: '',
      subtitle: '命名空间',
      weight: 500,
    } as GraphNode);
  }

  return sortTree(out);
}

/* ------------------------------------------------------------------ */
/* 分组统计                                                            */
/* ------------------------------------------------------------------ */

/** 递归统计组内**对象节点**的数量。 */
export function countLeaves(group: GraphNode): number {
  if (!group.nodes?.length) return 1;
  let total = 0;
  for (const child of group.nodes) total += countLeaves(child);
  return total;
}

/**
 * 组的 Kind 摘要 chips（数量降序，同数按 Kind 字母序）。
 *
 * 递归统计到对象节点为止 ⇒ 连通分量组也能给出真实的对象分布。
 */
export function kindSummary(
  group: GraphNode,
): Array<{ count: number; kind: string }> {
  const counts = new Map<string, number>();
  const visit = (n: GraphNode) => {
    if (!n.nodes?.length) {
      const k = n.kind || '?';
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return;
    }
    for (const child of n.nodes) visit(child);
  };
  visit(group);
  return [...counts.entries()]
    .map(([kind, count]) => ({ count, kind }))
    .toSorted((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

/**
 * 默认展开的节点 id 集合。
 *
 * 判定（对齐旧前端）：子节点 > 10 或该组内有边 ⇒ 默认折叠；其余默认展开。
 */
export function collectExpandedByDefault(groups: GraphNode[]): string[] {
  const out: string[] = [];
  const visit = (n: GraphNode) => {
    if (!n.nodes?.length) return;
    const hasEdges = (n.edges?.length ?? 0) > 0;
    const tooMany = n.nodes.length > 10;
    if (!tooMany && !hasEdges) out.push(n.id);
    for (const child of n.nodes) visit(child);
  };
  for (const g of groups) visit(g);
  return out;
}

/* ------------------------------------------------------------------ */
/* 画布布局                                                            */
/* ------------------------------------------------------------------ */

/** Kind → 配色分组。 */
const TONE_BY_KIND: Record<string, string> = {
  ConfigMap: 'config',
  CronJob: 'workload',
  DaemonSet: 'workload',
  Deployment: 'workload',
  EndpointSlice: 'service',
  Endpoints: 'service',
  Gateway: 'service',
  HTTPRoute: 'service',
  Ingress: 'service',
  Job: 'workload',
  PersistentVolume: 'storage',
  PersistentVolumeClaim: 'storage',
  Pod: 'pod',
  ReplicaSet: 'workload',
  Secret: 'config',
  Service: 'service',
  ServiceAccount: 'config',
  StatefulSet: 'workload',
};

/** 取 Kind 的配色分组。 */
export function kindTone(kind: string): string {
  return TONE_BY_KIND[kind] ?? 'other';
}

/** 层内排序：命名空间 → Kind 权重降序 → 名称。 */
function compareNodes(a: GraphNode, b: GraphNode): number {
  if (a.namespace !== b.namespace) {
    return a.namespace.localeCompare(b.namespace);
  }
  if (a.weight !== b.weight) return b.weight - a.weight;
  return a.label.localeCompare(b.label);
}

/** 无向邻接表。 */
function adjacencyOf(
  nodes: GraphNode[],
  edges: GraphEdge[],
): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const n of nodes) adj.set(n.id, new Set<string>());
  for (const e of edges) {
    const srcSet = adj.get(e.source);
    const tgtSet = adj.get(e.target);
    if (!srcSet || !tgtSet) continue;
    srcSet.add(e.target);
    tgtSet.add(e.source);
  }
  return adj;
}

/**
 * 分层：无入边节点为根，BFS 距离即层号；无连接的节点落在第 0 层。
 *
 * 用**无向**距离 ⇒ Deployment → ReplicaSet → Pod 这类 owner 链与
 * Service → Pod 这类引用边都能落在相邻列上。
 */
function assignLayers(
  nodes: GraphNode[],
  edges: GraphEdge[],
): Map<string, number> {
  const adj = adjacencyOf(nodes, edges);
  const hasIncoming = new Set(edges.map((e) => e.target));
  const roots = nodes
    .filter((n) => !hasIncoming.has(n.id))
    .toSorted(compareNodes);

  const layer = new Map<string, number>();
  const queue: string[] = [];
  for (const r of roots) {
    layer.set(r.id, 0);
    queue.push(r.id);
  }
  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    if (id === undefined) break;
    const d = layer.get(id);
    if (d === undefined) continue;
    for (const nb of adj.get(id) ?? []) {
      if (layer.has(nb)) continue;
      layer.set(nb, d + 1);
      queue.push(nb);
    }
  }
  for (const n of nodes) {
    if (!layer.has(n.id)) layer.set(n.id, 0);
  }
  return layer;
}

/** 重心法排序：减少同层节点之间的连线交叉。 */
function refineOrder(
  layers: GraphNode[][],
  adj: Map<string, Set<string>>,
): void {
  const layerIndex = new Map<string, number>();
  const idxInLayer = new Map<string, number>();
  layers.forEach((layer, li) => {
    layer.forEach((n, i) => {
      layerIndex.set(n.id, li);
      idxInLayer.set(n.id, i);
    });
  });

  const sweep = (li: number, ref: number) => {
    const layer = layers[li];
    if (!layer?.length) return;
    const scored = layer.map((n) => {
      const vals: number[] = [];
      for (const nb of adj.get(n.id) ?? []) {
        if (layerIndex.get(nb) !== ref) continue;
        const v = idxInLayer.get(nb);
        if (v !== undefined) vals.push(v);
      }
      const bary =
        vals.length > 0
          ? vals.reduce((a, b) => a + b, 0) / vals.length
          : (idxInLayer.get(n.id) ?? 0);
      return { bary, n };
    });
    scored.sort((a, b) => a.bary - b.bary || compareNodes(a.n, b.n));
    layers[li] = scored.map((s) => s.n);
    layers[li].forEach((n, i) => idxInLayer.set(n.id, i));
  };

  for (let li = 1; li < layers.length; li++) sweep(li, li - 1);
  for (let li = layers.length - 2; li >= 0; li--) sweep(li, li + 1);
}

/** 边的贝塞尔控制点。 */
function edgeControl(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
): [number, number, number, number] {
  const dx = tx - sx;
  if (dx >= 0) {
    const k = Math.max(36, dx / 2);
    return [sx + k, sy, tx - k, ty];
  }
  // 目标在左侧（回边）：向右绕行，避免压住节点。
  const k = 70;
  return [sx + k, sy, tx + k, ty];
}

/**
 * 布局：分层 + 重心排序 → SVG 坐标。
 *
 * 节点从左到右按层排列，层内纵向排布；边画成三次贝塞尔曲线并带标签。
 */
export function layoutGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: LayoutOptions = {},
): GraphLayout {
  const nodeW = options.nodeWidth ?? 190;
  const nodeH = options.nodeHeight ?? 46;
  const gapX = options.gapX ?? 110;
  const gapY = options.gapY ?? 16;
  const margin = options.margin ?? 30;

  if (nodes.length === 0) {
    return { edges: [], height: 0, nodes: [], width: 0 };
  }

  const layerOf = assignLayers(nodes, edges);
  const layerCount = Math.max(...layerOf.values()) + 1;
  const layers: GraphNode[][] = Array.from({ length: layerCount }, () => []);
  for (const n of nodes) {
    const li = layerOf.get(n.id);
    const bucket = li === undefined ? undefined : layers[li];
    if (bucket) bucket.push(n);
  }
  for (const layer of layers) layer.sort(compareNodes);
  refineOrder(layers, adjacencyOf(nodes, edges));

  const maxCount = Math.max(...layers.map((l) => l.length));
  const positions = new Map<string, { x: number; y: number }>();
  const positioned: PositionedNode[] = [];

  layers.forEach((layer, li) => {
    const yStart = margin + ((maxCount - layer.length) * (nodeH + gapY)) / 2;
    layer.forEach((n, i) => {
      const x = margin + li * (nodeW + gapX);
      const y = yStart + i * (nodeH + gapY);
      positions.set(n.id, { x, y });
      positioned.push({
        h: nodeH,
        id: n.id,
        layer: li,
        node: n,
        tone: kindTone(n.kind),
        w: nodeW,
        x,
        y,
      });
    });
  });

  const positionedEdges: PositionedEdge[] = [];
  for (const e of edges) {
    const s = positions.get(e.source);
    const t = positions.get(e.target);
    if (!s || !t) continue;
    const sx = s.x + nodeW;
    const sy = s.y + nodeH / 2;
    const tx = t.x;
    const ty = t.y + nodeH / 2;
    const [c1x, c1y, c2x, c2y] = edgeControl(sx, sy, tx, ty);
    positionedEdges.push({
      ...e,
      d: `M ${sx},${sy} C ${c1x},${c1y} ${c2x},${c2y} ${tx},${ty}`,
      labelX: (sx + 3 * c1x + 3 * c2x + tx) / 8,
      labelY: (sy + 3 * c1y + 3 * c2y + ty) / 8,
    });
  }

  return {
    edges: positionedEdges,
    height: margin * 2 + maxCount * (nodeH + gapY) - gapY,
    nodes: positioned,
    width: margin * 2 + (layerCount - 1) * (nodeW + gapX) + nodeW,
  };
}

/* ------------------------------------------------------------------ */
/* 展示工具                                                            */
/* ------------------------------------------------------------------ */

/** 截断文本。 */
export function truncate(text: string, max: number): string {
  const s = text ?? '';
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(1, max - 1))}…`;
}

/** 标量是否需要加引号。 */
function needsQuote(s: string): boolean {
  if (s === '') return true;
  if (/^\s|\s$/.test(s)) return true;
  if (s.includes(': ') || s.includes(' #')) return true;
  if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(s)) return true;
  if (/^(true|false|null|yes|no|on|off|~)$/i.test(s)) return true;
  if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return true;
  return false;
}

/** 标量 → YAML 字面量。 */
function scalar(v: any): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  const s = String(v);
  return needsQuote(s) ? JSON.stringify(s) : s;
}

function isScalar(v: any): boolean {
  return v === null || v === undefined || typeof v !== 'object';
}

/**
 * 对象 → YAML 文本（详情面板展示用，不引第三方 YAML 库）。
 */
export function toYaml(value: any, indent = 0): string {
  const pad = ' '.repeat(indent);
  if (isScalar(value)) return `${pad}${scalar(value)}`;

  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]`;
    return value
      .map((v) => {
        if (isScalar(v)) return `${pad}- ${scalar(v)}`;
        const nested = toYaml(v, indent + 2);
        return `${pad}- ${nested.slice(indent + 2)}`;
      })
      .join('\n');
  }

  const keys = Object.keys(value);
  if (keys.length === 0) return `${pad}{}`;
  return keys
    .map((k) => {
      const v = value[k];
      if (isScalar(v)) return `${pad}${k}: ${scalar(v)}`;
      if (Array.isArray(v) && v.length === 0) return `${pad}${k}: []`;
      if (
        !Array.isArray(v) &&
        typeof v === 'object' &&
        v !== null &&
        Object.keys(v).length === 0
      ) {
        return `${pad}${k}: {}`;
      }
      return `${pad}${k}:\n${toYaml(v, indent + 2)}`;
    })
    .join('\n');
}

/* ------------------------------------------------------------------ */
/* 渲染子集（大图保护）                                                */
/* ------------------------------------------------------------------ */

/** 建边选项。 */
export interface BuildEdgesOptions {
  /**
   * 是否使用关系索引（半连接加速）。
   *
   * 关掉则退回「命名空间分桶 + 全量扫描」，用于与索引路径做**逐条对照**。
   */
  useIndex?: boolean;
}

/** 渲染子集结果。 */
export interface RenderSubset {
  /** 参与渲染的边。 */
  edges: GraphEdge[];
  /** 参与渲染的节点。 */
  nodes: GraphNode[];
  /** 被裁掉的节点数（不做静默截断，如实回报）。 */
  omitted: number;
}

/**
 * 选出参与渲染的节点子集。
 *
 * 节点数超过 max 时：保留「关联度最高」的节点，并**始终**保留聚焦节点
 * 及其邻居；其余裁掉，数量由 omitted 如实回报。
 */
export function selectRenderSubset(
  nodes: GraphNode[],
  edges: GraphEdge[],
  max: number,
  focusId = '',
): RenderSubset {
  if (nodes.length <= max) return { edges, nodes, omitted: 0 };

  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }

  const keep = new Set<string>();
  if (focusId) {
    keep.add(focusId);
    for (const e of edges) {
      if (e.source === focusId) keep.add(e.target);
      if (e.target === focusId) keep.add(e.source);
    }
  }

  const rest = nodes
    .filter((n) => !keep.has(n.id))
    .toSorted(
      (a, b) =>
        (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
        a.label.localeCompare(b.label),
    );
  for (const n of rest) {
    if (keep.size >= max) break;
    keep.add(n.id);
  }

  const kept = nodes.filter((n) => keep.has(n.id));
  const keptEdges = edges.filter(
    (e) => keep.has(e.source) && keep.has(e.target),
  );
  return {
    edges: keptEdges,
    nodes: kept,
    omitted: nodes.length - kept.length,
  };
}

/** 按 uid 去重节点（同一对象可能被多个数据源命中）。 */
export function dedupeNodes(nodes: GraphNode[]): GraphNode[] {
  const seen = new Set<string>();
  const out: GraphNode[] = [];
  for (const n of nodes) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    out.push(n);
  }
  return out;
}
