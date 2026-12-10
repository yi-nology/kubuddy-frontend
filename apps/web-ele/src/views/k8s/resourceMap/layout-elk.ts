import type {
  GraphEdge,
  GraphLayout,
  GraphNode,
  PositionedEdge,
  PositionedNode,
} from './graph';

import { kindSummary, kindTone } from './graph';

/**
 * 资源全景图画布布局（ELK，对齐上游）。
 *
 * 上游 kuboard v4 原版 assets/js/GraphCanvas-*.js 的画布不是手写分层，而是把
 * 整图交给 elkjs 的 layered 算法，并把命名空间做成复合组（group 容器包住成员）。
 * 参数照抄上游：layered / direction=RIGHT / spacing 60 / NETWORK_SIMPLEX /
 * edgeRouting=SPLINES / considerModelOrder=NODES_AND_EDGES。
 *
 * 两处与上游的差异：
 *   1. 分组口径不在这里重算，直接吃 groupByMode() 的树 ⇒ 左侧分组树与画布容器
 *      同源（否则树里 37 个组、画布 37 个框对不上）。
 *   2. ELK 失败（worker 不可用）时由调用方回落到 graph.ts 的手写 layoutGraph，
 *      保证画布不会空着。
 */

/** 组容器的元信息：布局阶段产出，画布渲染直接消费。 */
type GroupMeta = {
  /** Kind 摘要（数量降序），折叠态渲成 `Kind ×N` chips。 */
  chips: Array<{ count: number; kind: string }>;
  /** 是否折叠（成员已隐藏）。 */
  collapsed: boolean;
  /** 组内对象数。 */
  count: number;
  /** 分组显示名。 */
  label: string;
  /** 级别副标题（命名空间 / 实例 / 节点）。 */
  subtitle: string;
};

/** 已定位的分组容器。 */
export interface PositionedGroup {
  /** 分组 id（与左侧树的组 id 一致）。 */
  id: string;
  /** 分组显示名。 */
  label: string;
  /** 分组副标题（命名空间 / 实例 / 节点）。 */
  subtitle: string;
  /** 组内对象数。 */
  count: number;
  /** Kind 摘要（数量降序）——折叠态在框内渲染成 `Kind ×N` chips。 */
  chips: Array<{ count: number; kind: string }>;
  /** 是否折叠态（成员已隐藏，只剩标题框）。 */
  collapsed: boolean;
  /** 左上角 x。 */
  x: number;
  /** 左上角 y。 */
  y: number;
  /** 宽。 */
  w: number;
  /** 高。 */
  h: number;
}

/** ELK 布局结果（比 GraphLayout 多一层分组容器）。 */
export interface ElkLayoutResult extends GraphLayout {
  /** 分组容器。 */
  groups: PositionedGroup[];
}

/** 布局参数。 */
export interface ElkLayoutOptions {
  /**
   * 容器宽高比（宽/高）。原版把 ResizeObserver 量到的画布宽高比喂给 elk.aspectRatio
   * （GraphCanvas-C2k9xXte.js 的 setAsp…），宽屏时整图会排得更扁 ⇒ 同样的数据 fit
   * 出来的百分比更高。缺省 1.5（原版默认值）。
   */
  aspectRatio?: number;
  /** 节点宽（默认 220，对齐原版）。 */
  nodeWidth?: number;
  /** 节点高（默认 80，对齐原版）。 */
  nodeHeight?: number;
  /**
   * 折叠的分组 id。
   *
   * 折叠组不喂成员（ELK 空容器默认 0×0），改用最小尺寸约束撑成标题框。
   */
  collapsedGroups?: string[];
}

interface ElkPoint {
  x: number;
  y: number;
}

interface ElkEdgeSection {
  startPoint: ElkPoint;
  endPoint: ElkPoint;
  bendPoints?: ElkPoint[];
}

interface ElkGraphEdge {
  id: string;
  sources: string[];
  targets: string[];
  sections?: ElkEdgeSection[];
  labels?: Array<{ x?: number; y?: number }>;
}

interface ElkGraphNode {
  id: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  children?: ElkGraphNode[];
  edges?: ElkGraphEdge[];
  layoutOptions?: Record<string, string>;
}

/** 节点尺寸：对齐原版 GraphCanvas（nodeWidth=220 / nodeHeight=80）。 */
const NODE_W = 220;
const NODE_H = 80;

/** 分组容器内边距（顶部留给组标题）。 */
const GROUP_PADDING = '[top=30,left=14,bottom=14,right=14]';

/** 上游同款布局参数。 */
const ROOT_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  // 注意：aspectRatio 由 buildRootOptions() 按容器宽高覆盖（原版 ResizeObserver 同款）。
  'elk.aspectRatio': '1.5',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'SPLINES',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.spacing.nodeNodeBetweenLayers': '60',
  'elk.padding': '[top=20,left=20,bottom=20,right=20]',
  'elk.spacing.nodeNode': '60',
};

/** 递归收集组内的对象节点 id（连通分量组也一并摊平）。 */
function collectLeafIds(group: GraphNode, out: string[]): void {
  if (group.nodes?.length) {
    for (const child of group.nodes) collectLeafIds(child, out);
    return;
  }
  out.push(group.id);
}

/** 二次贝塞尔平滑：穿过折点中点，视觉上接近上游的 SPLINES。 */
function smoothPath(points: ElkPoint[]): string {
  const pts = points.filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
  );
  const first = pts[0];
  if (!first) return '';
  if (pts.length === 1) return `M ${first.x},${first.y}`;
  const head = `M ${first.x},${first.y}`;
  if (pts.length === 2) {
    const only = pts[1];
    return only ? `${head} L ${only.x},${only.y}` : head;
  }
  let d = head;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const cur = pts[i];
    const next = pts[i + 1];
    if (!cur || !next) break;
    const mx = (cur.x + next.x) / 2;
    const my = (cur.y + next.y) / 2;
    d += ` Q ${cur.x},${cur.y} ${mx},${my}`;
  }
  const last = pts[pts.length - 1];
  return last ? `${d} L ${last.x},${last.y}` : d;
}

/**
 * 组装 ELK 图：根 → [分组容器 → 成员节点] + 顶层散节点。
 *
 * 边必须声明在**共同祖先**上：同组边挂容器，跨组边挂根，否则 ELK 会丢弃。
 */
function buildElkGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  groupsTree: GraphNode[],
  options: ElkLayoutOptions,
): {
  graph: ElkGraphNode;
  groupMeta: Map<string, GroupMeta>;
} {
  const nodeW = options.nodeWidth ?? NODE_W;
  const nodeH = options.nodeHeight ?? NODE_H;
  // 容器宽高比（原版 ResizeObserver → elk.aspectRatio；缺省 1.5）。
  const canvasAspect =
    Number.isFinite(options.aspectRatio) && (options.aspectRatio ?? 0) > 0
      ? (options.aspectRatio as number)
      : 1.5;
  const alive = new Set(nodes.map((n) => n.id));

  const groupMeta = new Map<string, GroupMeta>();
  const collapsedIds = new Set(options.collapsedGroups);
  const parentOf = new Map<string, string>();
  const containers: ElkGraphNode[] = [];
  // 折叠组的全部叶子：既不参与布局，也不能落成顶层散节点或悬空边（上游的可见性
  // 遍历遇到 collapsed 组就不下钻，这里自洽地守住同一条边界）。
  const hiddenLeaves = new Set<string>();

  for (const group of groupsTree) {
    if (!group.nodes?.length) continue;
    const leafIds: string[] = [];
    collectLeafIds(group, leafIds);
    const members = leafIds.filter((id) => alive.has(id));
    const elkId = `group:${group.id}`;

    // 折叠组：成员不参与布局，用最小尺寸把空容器撑成标题框（否则 ELK 给 0×0）。
    if (collapsedIds.has(group.id)) {
      for (const id of leafIds) hiddenLeaves.add(id);
      containers.push({
        children: [],
        id: elkId,
        layoutOptions: {
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          // 折叠框 = 标题行 + 一行 Kind chips（原版折叠后就是这个形态）。
          'elk.nodeSize.minimum': '(300, 132)',
          'elk.padding': GROUP_PADDING,
        },
      });
      groupMeta.set(elkId, {
        chips: kindSummary(group),
        collapsed: true,
        count: leafIds.length,
        label: group.label,
        subtitle: group.subtitle,
      });
      continue;
    }

    if (members.length === 0) continue;

    for (const id of members) parentOf.set(id, elkId);
    containers.push({
      children: members.map((id) => ({ height: nodeH, id, width: nodeW })),
      id: elkId,
      layoutOptions: { 'elk.padding': GROUP_PADDING },
    });
    groupMeta.set(elkId, {
      chips: kindSummary(group),
      collapsed: false,
      count: members.length,
      label: group.label,
      subtitle: group.subtitle,
    });
  }

  const loose: ElkGraphNode[] = nodes
    .filter((n) => !parentOf.has(n.id) && !hiddenLeaves.has(n.id))
    .map((n) => ({ height: nodeH, id: n.id, width: nodeW }));

  const rootEdges: ElkGraphEdge[] = [];
  const edgesByGroup = new Map<string, ElkGraphEdge[]>();
  for (const edge of edges) {
    if (hiddenLeaves.has(edge.source) || hiddenLeaves.has(edge.target))
      continue;
    const from = parentOf.get(edge.source);
    const to = parentOf.get(edge.target);
    const item: ElkGraphEdge = {
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
    };
    if (!from || from !== to) {
      rootEdges.push(item);
      continue;
    }
    const bucket = edgesByGroup.get(from);
    if (bucket) bucket.push(item);
    else edgesByGroup.set(from, [item]);
  }
  for (const [groupId, groupEdges] of edgesByGroup) {
    const container = containers.find((c) => c.id === groupId);
    if (container) container.edges = groupEdges;
  }

  return {
    graph: {
      children: [...containers, ...loose],
      edges: rootEdges,
      id: 'root',
      layoutOptions: {
        ...ROOT_OPTIONS,
        'elk.aspectRatio': String(canvasAspect),
      },
    },
    groupMeta,
  };
}

/** 把 ELK 结果摊平成绝对坐标。 */
function flatten(
  graph: ElkGraphNode,
  meta: {
    edgeById: Map<string, GraphEdge>;
    groupMeta: Map<string, GroupMeta>;
    nodeById: Map<string, GraphNode>;
  },
): ElkLayoutResult {
  const groups: PositionedGroup[] = [];
  const positioned: PositionedNode[] = [];
  const positionedEdges: PositionedEdge[] = [];

  const pushEdges = (owner: ElkGraphNode, dx: number, dy: number) => {
    for (const edge of owner.edges ?? []) {
      const source = edge.sources[0];
      const target = edge.targets[0];
      if (!source || !target) continue;
      const raw = meta.edgeById.get(`${source}->${target}`);
      if (!raw) continue;
      const section = edge.sections?.[0];
      const points = section
        ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
        : [];
      const abs = points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      const d = smoothPath(abs);
      if (!d) continue;
      const label = edge.labels?.[0];
      const mid = abs[Math.floor(abs.length / 2)];
      positionedEdges.push({
        ...raw,
        d,
        labelX: label?.x === undefined ? (mid?.x ?? dx) : label.x + dx,
        labelY: label?.y === undefined ? (mid?.y ?? dy) : label.y + dy,
      });
    }
  };

  for (const child of graph.children ?? []) {
    const gx = child.x ?? 0;
    const gy = child.y ?? 0;
    const info = meta.groupMeta.get(child.id);
    if (info) {
      groups.push({
        chips: info.chips ?? [],
        collapsed: info.collapsed,
        count: info.count,
        h: child.height ?? 0,
        id: child.id.replace(/^group:/, ''),
        label: info.label,
        subtitle: info.subtitle,
        w: child.width ?? 0,
        x: gx,
        y: gy,
      });
      for (const leaf of child.children ?? []) {
        const node = meta.nodeById.get(leaf.id);
        if (!node) continue;
        positioned.push({
          h: leaf.height ?? NODE_H,
          id: leaf.id,
          layer: 0,
          node,
          tone: kindTone(node.kind),
          w: leaf.width ?? NODE_W,
          x: gx + (leaf.x ?? 0),
          y: gy + (leaf.y ?? 0),
        });
      }
      pushEdges(child, gx, gy);
      continue;
    }

    // 顶层散节点：不分组（groupsTree 为空）或该对象不属于任何组时，ELK 把它
    // 直接挂在根下 —— 既没有 children，也不在 groupMeta 里。此前这里只收
    // 容器的成员，散节点被静默丢弃：ELK 明明算出了坐标，摊平后却一个节点都
    // 没有（边的 section 在根上照样产出，于是表现为「有边无点」或整图为空）。
    const loose = meta.nodeById.get(child.id);
    if (!loose) continue;
    positioned.push({
      h: child.height ?? NODE_H,
      id: child.id,
      layer: 0,
      node: loose,
      tone: kindTone(loose.kind),
      w: child.width ?? NODE_W,
      x: gx,
      y: gy,
    });
  }
  pushEdges(graph, 0, 0);

  return {
    edges: positionedEdges,
    groups,
    height: graph.height ?? 0,
    nodes: positioned,
    width: graph.width ?? 0,
  };
}

/** ELK 不可用（worker 加载失败且主线程版也失败）。 */
export class ElkUnavailableError extends Error {}

/**
 * 用 ELK 计算画布布局。
 *
 * @param nodes 参与渲染的对象节点（扁平）
 * @param edges 参与渲染的关系边
 * @param groupsTree groupByMode() 产出的分组树（容器与左侧树同源）
 */
export async function layoutWithElk(
  nodes: GraphNode[],
  edges: GraphEdge[],
  groupsTree: GraphNode[],
  options: ElkLayoutOptions = {},
): Promise<ElkLayoutResult> {
  // 折叠组即使成员全不可见也要出框：否则「把所有组都折叠」时画布被清空，
  // 连点回展开的组框都没有了（自锁）。
  const collapsedRefs = new Set(options.collapsedGroups);
  const hasCollapsedBox = groupsTree.some((g) => collapsedRefs.has(g.id));
  if (nodes.length === 0 && !hasCollapsedBox) {
    return { edges: [], groups: [], height: 0, nodes: [], width: 0 };
  }
  const { graph, groupMeta } = buildElkGraph(nodes, edges, groupsTree, options);
  const elk = await getElk();
  const result = (await elk.layout(graph)) as ElkGraphNode;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edgeById = new Map(edges.map((e) => [`${e.source}->${e.target}`, e]));
  return flatten(result, { edgeById, groupMeta, nodeById });
}

/** ELK 实例（惰性创建；worker 不可用时退到主线程版）。 */
let elkInstance: null | {
  layout: (graph: ElkGraphNode) => Promise<ElkGraphNode>;
} = null;

async function getElk(): Promise<{
  layout: (graph: ElkGraphNode) => Promise<ElkGraphNode>;
}> {
  if (elkInstance) return elkInstance;
  try {
    const [{ default: ELK }, worker] = await Promise.all([
      import('elkjs/lib/elk-api.js'),
      import('elkjs/lib/elk-worker.min.js?url'),
    ]);
    elkInstance = new ELK({ workerUrl: worker.default }) as unknown as {
      layout: (graph: ElkGraphNode) => Promise<ElkGraphNode>;
    };
    return elkInstance;
  } catch {
    try {
      const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
      elkInstance = new ELK() as unknown as {
        layout: (graph: ElkGraphNode) => Promise<ElkGraphNode>;
      };
      return elkInstance;
    } catch (error) {
      throw new ElkUnavailableError(String(error));
    }
  }
}
