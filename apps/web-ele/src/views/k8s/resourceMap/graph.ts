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
  /** 展示名（对齐原版 i18n：Pod 显示「容器组」、PVC 显示「PVC」）。 */
  label: string;
  /** 是否命名空间级。 */
  namespaced: boolean;
  /** 是否默认勾选。 */
  defaultChecked: boolean;
  /** 由 CRD 动态生成的源（原版「自定义资源」组）。 */
  dynamicCR?: boolean;
}

/** 数据源分组（对齐原版 resourceMapSources 的 8 个类目）。 */
export interface DataSourceGroup {
  /** 分组是否默认启用（仅展示用；勾选粒度仍是单个源）。 */
  defaultEnabled: boolean;
  /** 分组 id（workloads / storage / …）。 */
  id: string;
  /** 分组名。 */
  label: string;
  /** 组内数据源。 */
  sources: DataSource[];
}

/** 目录表一行：[resource, label, apiVersion, namespaced, defaultChecked]。 */
type SourceRow = [
  resource: string,
  label: string,
  apiVersion: string,
  namespaced: boolean,
  defaultChecked: boolean,
];

/**
 * 数据源目录。
 *
 * 逐项照抄 Kuboard v4.3.7.1 的 `resourceMapSources` 表（8 个分组、项内顺序、
 * apiVersion 与 namespaced 标志全按原版），apiGroup 由 apiVersion 前缀推导
 * （`v1` ⇒ 核心组空串）。这样「数据源」弹层的分组、条目与默认勾选与原版一一
 * 对应：默认仍是旧的 10 项（容器组 / Deployment / StatefulSet / DaemonSet /
 * ReplicaSet / PVC / Service / Ingress / ConfigMap / Secret），顺序也一致。
 */
const SOURCE_TABLE: Array<{
  defaultEnabled: boolean;
  id: string;
  label: string;
  rows: SourceRow[];
}> = [
  {
    id: 'workloads',
    label: '工作负载',
    defaultEnabled: true,
    rows: [
      ['pods', '容器组', 'v1', true, true],
      ['deployments', 'Deployment', 'apps/v1', true, true],
      ['statefulsets', 'StatefulSet', 'apps/v1', true, true],
      ['daemonsets', 'DaemonSet', 'apps/v1', true, true],
      ['replicasets', 'ReplicaSet', 'apps/v1', true, true],
      ['jobs', 'Job', 'batch/v1', true, false],
      ['cronjobs', 'CronJob', 'batch/v1', true, false],
      ['jobsets', 'JobSet', 'jobset.x-k8s.io/v1', true, false],
    ],
  },
  {
    id: 'storage',
    label: '存储',
    defaultEnabled: true,
    rows: [
      ['persistentvolumeclaims', 'PVC', 'v1', true, true],
      ['persistentvolumes', 'PV', 'v1', false, false],
      ['storageclasses', 'StorageClass', 'storage.k8s.io/v1', false, false],
      ['csidrivers', 'CSIDriver', 'storage.k8s.io/v1', false, false],
      ['csinodes', 'CSINode', 'storage.k8s.io/v1', false, false],
      [
        'volumeattachments',
        'VolumeAttachment',
        'storage.k8s.io/v1',
        false,
        false,
      ],
    ],
  },
  {
    id: 'network',
    label: '网络',
    defaultEnabled: true,
    rows: [
      ['services', 'Service', 'v1', true, true],
      ['endpoints', 'Endpoints', 'v1', true, false],
      ['endpointslices', 'EndpointSlice', 'discovery.k8s.io/v1', true, false],
      ['ingresses', 'Ingress', 'networking.k8s.io/v1', true, true],
      ['ingressclasses', 'IngressClass', 'networking.k8s.io/v1', false, false],
      ['networkpolicies', 'NetworkPolicy', 'networking.k8s.io/v1', true, false],
    ],
  },
  {
    id: 'security',
    label: '安全',
    defaultEnabled: false,
    rows: [
      ['serviceaccounts', 'ServiceAccount', 'v1', true, false],
      ['roles', 'Role', 'rbac.authorization.k8s.io/v1', true, false],
      [
        'rolebindings',
        'RoleBinding',
        'rbac.authorization.k8s.io/v1',
        true,
        false,
      ],
      [
        'clusterroles',
        'ClusterRole',
        'rbac.authorization.k8s.io/v1',
        false,
        false,
      ],
      [
        'clusterrolebindings',
        'ClusterRoleBinding',
        'rbac.authorization.k8s.io/v1',
        false,
        false,
      ],
    ],
  },
  {
    id: 'configuration',
    label: '配置',
    defaultEnabled: true,
    rows: [
      ['configmaps', 'ConfigMap', 'v1', true, true],
      ['secrets', 'Secret', 'v1', true, true],
      ['horizontalpodautoscalers', 'HPA', 'autoscaling/v2', true, false],
      ['verticalpodautoscalers', 'VPA', 'autoscaling.k8s.io/v1', true, false],
      ['poddisruptionbudgets', 'PDB', 'policy/v1', true, false],
      ['resourcequotas', 'ResourceQuota', 'v1', true, false],
      ['limitranges', 'LimitRange', 'v1', true, false],
      [
        'priorityclasses',
        'PriorityClass',
        'scheduling.k8s.io/v1',
        false,
        false,
      ],
      ['runtimeclasses', 'RuntimeClass', 'node.k8s.io/v1', false, false],
      ['leases', 'Lease', 'coordination.k8s.io/v1', false, false],
    ],
  },
  {
    id: 'cluster',
    label: '集群',
    defaultEnabled: false,
    rows: [
      ['nodes', '节点', 'v1', false, false],
      ['namespaces', '名称空间', 'v1', false, false],
      ['events', '事件', 'v1', true, false],
    ],
  },
  {
    id: 'gateway-beta',
    label: 'Gateway (Beta)',
    defaultEnabled: false,
    rows: [
      [
        'gatewayclasses',
        'GatewayClass',
        'gateway.networking.k8s.io/v1',
        false,
        false,
      ],
      ['gateways', 'Gateway', 'gateway.networking.k8s.io/v1', true, false],
      ['httproutes', 'HTTPRoute', 'gateway.networking.k8s.io/v1', true, false],
      ['grpcroutes', 'GRPCRoute', 'gateway.networking.k8s.io/v1', true, false],
      ['tcproutes', 'TCPRoute', 'gateway.networking.k8s.io/v1', true, false],
      ['tlsroutes', 'TLSRoute', 'gateway.networking.k8s.io/v1', true, false],
      ['udproutes', 'UDPRoute', 'gateway.networking.k8s.io/v1', true, false],
      [
        'referencegrants',
        'ReferenceGrant',
        'gateway.networking.k8s.io/v1',
        true,
        false,
      ],
      [
        'backendtlspolicies',
        'BackendTLSPolicy',
        'gateway.networking.k8s.io/v1alpha3',
        true,
        false,
      ],
      [
        'backendtrafficpolicies',
        'BackendTrafficPolicy',
        'gateway.networking.k8s.io/v1alpha3',
        true,
        false,
      ],
    ],
  },
  {
    // 原版：这一组运行时由集群里的 CRD 动态生成，静态表里为空。
    id: 'customresource',
    label: '自定义资源',
    defaultEnabled: false,
    rows: [],
  },
];

/** 目录表一行 → 数据源（apiGroup 由 apiVersion 前缀推导）。 */
function toSource([
  resource,
  label,
  apiVersion,
  namespaced,
  defaultChecked,
]: SourceRow): DataSource {
  const slash = apiVersion.indexOf('/');
  return {
    apiGroup: slash > 0 ? apiVersion.slice(0, slash) : '',
    apiVersion,
    defaultChecked,
    label,
    namespaced,
    resource,
  };
}

/** 数据源分组（原版 8 个类目，最后一个运行时填充 CRD 源）。 */
export const DATA_SOURCE_GROUPS: DataSourceGroup[] = SOURCE_TABLE.map((g) => ({
  defaultEnabled: g.defaultEnabled,
  id: g.id,
  label: g.label,
  sources: g.rows.map((row) => toSource(row)),
}));

/** 全部静态数据源（扁平，供取数与全选用）。 */
export const DATA_SOURCES: DataSource[] = DATA_SOURCE_GROUPS.flatMap(
  (g) => g.sources,
);

/**
 * 由集群内的 CRD 生成「自定义资源」组的数据源。
 *
 * 对齐原版 `resourceMapSources.js` 的 `W()`：只读集群缓存里的
 * `apiextensions.k8s.io/customresourcedefinitions`，取 spec.group /
 * spec.names.plural / spec.names.kind / spec.versions[0].name / spec.scope；
 * 原版没有直连兜底，这里也不做（拿不到就是空组）。
 *
 * 顺序照抄缓存返回顺序（原版 `W()` 也不排序），只有一处刻意不同：同一
 * `group/plural` 的重复 CRD 只保留第一条 —— 我们的勾选状态是按 resource
 * 名存的，重复条目会互相串勾（原版同样共享 id，只是会显示两行）。
 */
export function crdSources(crdItems: any[]): DataSource[] {
  const out: DataSource[] = [];
  const seen = new Set<string>();
  for (const item of crdItems) {
    const spec = (item?.data ?? item)?.spec;
    const plural = spec?.names?.plural;
    if (!plural) continue;
    const group = String(spec.group ?? '');
    const key = `${group}/${plural}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      apiGroup: group,
      apiVersion: `${group}/${spec.versions?.[0]?.name || 'v1'}`,
      defaultChecked: false,
      dynamicCR: true,
      label: String(spec.names.kind || plural),
      namespaced: spec.scope === 'Namespaced',
      resource: String(plural),
    });
  }
  return out;
}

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
 * 分组口径（对齐原版工具条的「分组方式」：命名空间 / 实例 / 节点）。
 */
export type GroupMode = 'instance' | 'namespace' | 'node';

/** 分组规格。 */
interface GroupingSpec {
  /** 分组键（返回空串 ⇒ 该对象直接挂在顶层）。 */
  keyOf: (n: GraphNode) => string;
  /** 组的显示名。 */
  labelOf: (key: string, members: GraphNode[]) => string;
  /** 组的命名空间。 */
  namespaceOf?: (key: string, members: GraphNode[]) => string;
  /** 组副标题（同时进 id 前缀）。 */
  subtitle: string;
  /**
   * 只有一个成员时是否仍然成组。
   *
   * 对齐原版 groupByKey（GraphCanvas-*.js 的 St()）：命名空间 / 节点口径
   * 允许单成员成组（allowSingleMemberGroup = true），实例口径不允许
   * （单成员对象直接摊平到上层，不额外套一层框）。
   */
  allowSingleMemberGroup?: boolean;
}

/** 连通分量 → 组节点（单体分量直接返回对象节点）。 */
function componentNode(
  comp: { edges: GraphEdge[]; nodes: GraphNode[] },
  subtitle: string,
): GraphNode {
  const only = comp.nodes[0];
  if (comp.nodes.length === 1 && only) return only;
  const rep = representative(comp.nodes);
  const compId = `cc:${rep?.namespace ?? ''}:${rep?.id ?? 'unknown'}`;
  const sub = `连通子图 (${comp.nodes.length} 个资源)`;
  return {
    clusterId: rep?.clusterId ?? '',
    edges: comp.edges,
    groupSubtitle: sub,
    id: compId,
    kind: rep?.kind ?? '',
    kubeObject: rep?.kubeObject,
    // 原版：代表对象有 kind 时用它自己的名字，否则退到通用名。
    label: rep?.kind ? rep.label : 'Connected Components',
    namespace: rep?.namespace ?? '',
    nodes: comp.nodes.toSorted((a, b) => (b.weight ?? 500) - (a.weight ?? 500)),
    sourceId: rep?.sourceId ?? '',
    subtitle: subtitle || sub,
    weight: 500,
  } as GraphNode;
}

/** 通用分组：按 key 归组 → 组内拆连通分量 → 排序。 */
function groupByKey(
  nodes: GraphNode[],
  edges: GraphEdge[],
  spec: GroupingSpec,
): GraphNode[] {
  const buckets = new Map<string, GraphNode[]>();
  const top: GraphNode[] = [];
  for (const n of nodes) {
    const key = spec.keyOf(n);
    if (!key) {
      top.push(n);
      continue;
    }
    const bucket = buckets.get(key);
    if (bucket) bucket.push(n);
    else buckets.set(key, [n]);
  }

  const out: GraphNode[] = [];
  for (const [key, members] of buckets) {
    // 原版：单成员且口径不允许成组 ⇒ 对象直接摊平，不套框。
    if (members.length === 1 && !spec.allowSingleMemberGroup) {
      out.push(members[0] as GraphNode);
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
        children = comps.map((comp) => componentNode(comp, spec.subtitle));
      }
    }
    out.push({
      clusterId: members[0]?.clusterId ?? '',
      groupSubtitle: spec.subtitle,
      id: `group:${spec.subtitle}-${key}`,
      kind: '',
      kubeObject: representative(members)?.kubeObject,
      label: spec.labelOf(key, members),
      namespace: spec.namespaceOf
        ? spec.namespaceOf(key, members)
        : (members[0]?.namespace ?? ''),
      nodes: children,
      sourceId: '',
      subtitle: spec.subtitle,
      weight: 500,
    } as GraphNode);
  }
  out.push(...top);
  return sortTree(out);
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
  return groupByKey(nodes, edges, {
    keyOf: (n) => n.namespace || '',
    labelOf: (key) => key,
    subtitle: '命名空间',
    allowSingleMemberGroup: true,
  });
}

/**
 * 实例名（「分组方式 = 实例」用）。
 *
 * 口径：标准标签 app.kubernetes.io/instance → app → k8s-app → name；
 * 都没有则退到 ownerReferences 的名字，并去掉 ReplicaSet/Job 的 hash 后缀
 * （`web-5d8f9c7b6` ⇒ `web`），最后退到对象自身的名字。
 */
function instanceNameOf(n: GraphNode): string {
  const meta = n.kubeObject?.metadata ?? {};
  const labels = meta.labels ?? {};
  for (const key of ['app.kubernetes.io/instance', 'app', 'k8s-app', 'name']) {
    const value = labels[key];
    if (typeof value === 'string' && value) return value;
  }
  const owner = meta.ownerReferences?.[0]?.name;
  if (typeof owner === 'string' && owner) {
    const stripped = owner.replace(/-[a-z0-9]{5,10}(-[a-z0-9]{4,6})?$/i, '');
    return stripped || owner;
  }
  // 既无实例标签、也无 owner ⇒ 归到「（无实例）」桶，避免每个对象各成一组。
  return '';
}

/**
 * 对象 → 所在节点名（「分组方式 = 节点」用）。
 *
 * Pod 直接取 spec.nodeName，再沿无向边扩散到同一条 owner / selector 链上的
 * 对象（Deployment → ReplicaSet → Pod 同节点）⇒ 未调度的对象仍然落在顶层。
 */
function nodeNameMap(
  nodes: GraphNode[],
  edges: GraphEdge[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const n of nodes) {
    if (n.kind !== 'Pod') continue;
    const name = n.kubeObject?.spec?.nodeName;
    if (typeof name === 'string' && name) map.set(n.id, name);
  }
  const adj = adjacencyOf(nodes, edges);
  const queue = [...map.keys()];
  for (let i = 0; i < queue.length; i += 1) {
    const id = queue[i];
    if (!id) continue;
    const host = map.get(id);
    if (!host) continue;
    for (const nb of adj.get(id) ?? []) {
      if (map.has(nb)) continue;
      map.set(nb, host);
      queue.push(nb);
    }
  }
  return map;
}

/** 按实例分组（命名空间内同名实例归一组，组内再拆连通分量）。 */
export function groupByInstance(
  nodes: GraphNode[],
  edges: GraphEdge[],
): GraphNode[] {
  return groupByKey(nodes, edges, {
    keyOf: (n) =>
      n.namespace ? `${n.namespace}/${instanceNameOf(n) || '（无实例）'}` : '',
    labelOf: (key) => key.slice(key.indexOf('/') + 1),
    namespaceOf: (key) => key.slice(0, key.indexOf('/')),
    subtitle: '实例',
    allowSingleMemberGroup: false,
  });
}

/** 按节点分组（Pod 及其同链对象归到所在节点；未调度的对象挂顶层）。 */
export function groupByNode(
  nodes: GraphNode[],
  edges: GraphEdge[],
): GraphNode[] {
  const hostOf = nodeNameMap(nodes, edges);
  return groupByKey(nodes, edges, {
    keyOf: (n) => hostOf.get(n.id) ?? '',
    labelOf: (key) => key,
    namespaceOf: () => '',
    subtitle: '节点',
    allowSingleMemberGroup: true,
  });
}

/** 按工具条选择的「分组方式」分组。 */
export function groupByMode(
  nodes: GraphNode[],
  edges: GraphEdge[],
  mode: GroupMode,
): GraphNode[] {
  switch (mode) {
    case 'instance': {
      return groupByInstance(nodes, edges);
    }
    case 'node': {
      return groupByNode(nodes, edges);
    }
    default: {
      return groupByNamespace(nodes, edges);
    }
  }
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
 * 递归统计一棵分组树里的**全部节点数**（组 + 对象，含折叠组里的成员）。
 *
 * 对齐原版 `Ca()`（GraphCanvas-*.js）：`let t=0; const n=[e]; while(n.length){const o=n.pop();
 * t++; o.nodes && n.push(...o.nodes)}`。原版用它算 `graphSize`，Toolbar 再据
 * `graphSize < 50 && graphSize > 0` 决定是否渲染「全部展开」。
 *
 * 注意：这是**树里所有节点**，不是「画到画布上的节点」——折叠组的成员也要算，
 * 否则大图会被误判成小图而多出「全部展开」。
 */
export function countTreeNodes(node: GraphNode): number {
  let total = 0;
  const stack: GraphNode[] = [node];
  while (stack.length > 0) {
    const current = stack.pop() as GraphNode;
    total += 1;
    if (current.nodes) stack.push(...current.nodes);
  }
  return total;
}

/**
 * 是否是分组节点（有子节点）。
 *
 * 原版里「组」= 带 nodes 的节点（命名空间组 / 连通分量组），
 * 对象节点一律没有 nodes。
 */
export function isGroupNode(n: GraphNode): boolean {
  return Array.isArray(n.nodes) && n.nodes.length > 0;
}

/**
 * 组的**直接**子节点数（原版徽标口径）。
 *
 * 原版 GroupNode 的计数徽标取 `node.nodes.length`（直接子节点），
 * 不是递归统计的对象数：命名空间组显示的是「子组 + 散对象」的个数，
 * 连通分量组显示的是「组内对象数」。
 */
export function childCount(group: GraphNode): number {
  return group.nodes?.length ?? 0;
}

/**
 * 组的**直接**子节点 Kind 摘要（原版折叠态 chips 口径）。
 *
 * 原版 chips 只统计直接子节点：连通分量组按子对象 kind 计数；
 * 命名空间组按子组（连通分量取代表对象的 kind）与散对象混合计数。
 */
export function directKindSummary(
  group: GraphNode,
): Array<{ count: number; kind: string }> {
  const counts = new Map<string, number>();
  for (const child of group.nodes ?? []) {
    const kind = child.kind || '?';
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([kind, count]) => ({ count, kind }))
    .toSorted((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

/**
 * 分组的**默认折叠**口径（对齐原版 applyCollapsed）。
 *
 * 原版规则：直接子节点 > 10 或该组自带边（连通分量组必然有边）⇒ 默认折叠；
 * 根节点与「当前选中节点」除外。
 */
export function defaultCollapsed(group: GraphNode): boolean {
  return childCount(group) > 10 || (group.edges?.length ?? 0) > 0;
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
  const nodeW = options.nodeWidth ?? 220;
  const nodeH = options.nodeHeight ?? 80;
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
/* 状态过滤：保留命中对象的连通上下文                                  */
/* ------------------------------------------------------------------ */

/**
 * 按「种子节点 + 其所在连通分量」裁剪节点。
 *
 * 原版资源全景图的状态过滤不是严格过滤：GraphCanvas 的 filterByStatus 先取出
 * 命中的节点，再沿边做一次 BFS 把它们所在的连通分量整块留下 —— 目的是过滤
 * 后仍能看到「这些异常对象跟什么有关」。复刻此前是严格过滤，过滤完只剩孤立
 * 节点、边全消失。
 *
 * @param nodes 候选节点（已按命名空间过滤）
 * @param edges 候选节点之间的边
 * @param seeds 命中节点 id 集合
 */
export function expandByContext(
  nodes: GraphNode[],
  edges: GraphEdge[],
  seeds: Set<string>,
): GraphNode[] {
  if (seeds.size === 0) return [];
  const keep = new Set(seeds);
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const a = adj.get(e.source);
    if (a) a.push(e.target);
    else adj.set(e.source, [e.target]);
    const b = adj.get(e.target);
    if (b) b.push(e.source);
    else adj.set(e.target, [e.source]);
  }
  const queue = [...keep];
  while (queue.length > 0) {
    const cur = queue.pop();
    if (cur === undefined) break;
    for (const nb of adj.get(cur) ?? []) {
      if (!keep.has(nb)) {
        keep.add(nb);
        queue.push(nb);
      }
    }
  }
  return nodes.filter((n) => keep.has(n.id));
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
