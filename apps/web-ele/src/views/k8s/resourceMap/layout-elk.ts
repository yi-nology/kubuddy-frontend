import type {
  GraphEdge,
  GraphLayout,
  GraphNode,
  PositionedEdge,
  PositionedNode,
} from './graph';

import { childCount, directKindSummary, isGroupNode, kindTone } from './graph';

/**
 * 资源全景图画布布局（ELK，**对齐原版 v4 的嵌套分组布局**）。
 *
 * 原版 assets/js/GraphCanvas-*.js 的画布不是「一层命名空间框 + 平铺卡片」，
 * 而是**多层嵌套**：命名空间组（group:namespace-*）里再放连通分量组
 * （cc:*，即原版的「连通子图」），组里才放对象卡片。原版的折叠规则、
 * 组框尺寸、边的挂载位置都有固定口径，这里逐条照抄：
 *
 *  1. **组 = 带 nodes 的节点**；命名空间组 / 连通分量组都是组，对象不是。
 *  2. **默认折叠**：直接子节点 > 10 或该组自带边 ⇒ 折叠
 *     （连通分量组必然带边 ⇒ 默认折叠；命名空间组一般不带边 ⇒ 默认展开）。
 *  3. **组框尺寸**：折叠组固定 360×60；展开组 = max(ELK 尺寸,
 *     子节点外接框 + 20, 360×120)。
 *  4. **边只挂在连通分量组上**（原版命名空间组不带 edges）⇒ 默认态
 *     （分量组都折叠着）画布上**看不到连线**，与原版一致。
 *  5. **组内布局**：带边 ⇒ layered（RIGHT / spacing 40 / SPLINES），
 *     不带边 ⇒ rectpacking（ASPECT_RATIO_DRIVEN）。
 *  6. **根布局**：rectpacking + aspectRatio（画布宽高比）+ padding 20。
 *
 * 与原版的差异仅在渲染技术（复刻用 SVG 自绘，原版用 vue-flow 的 group node），
 * 语义与尺寸口径一致。
 */

/** 组容器的元信息：布局阶段产出，画布渲染直接消费。 */
type GroupMeta = {
  /** 直接子节点的 Kind 摘要（数量降序）——折叠态渲成 `Kind ×N` chips。 */
  chips: Array<{ count: number; kind: string }>;
  /** 是否折叠（成员已隐藏）。 */
  collapsed: boolean;
  /** 直接子节点数（原版徽标口径）。 */
  count: number;
  /** 是否连通分量组（原版用 Share 图标而非折叠箭头）。 */
  isCc: boolean;
  /** 分组显示名。 */
  label: string;
  /** 副标题（命名空间 / 连通子图 (N 个资源)）——仅展开态显示。 */
  subtitle: string;
};

/** 已定位的分组容器。 */
export interface PositionedGroup {
  /** 分组 id（与分组树一致：group:namespace-* / cc:*）。 */
  id: string;
  /** 分组显示名。 */
  label: string;
  /** 分组副标题（仅展开态渲染）。 */
  subtitle: string;
  /** 直接子节点数（原版徽标）。 */
  count: number;
  /** 直接子节点 Kind 摘要——折叠态在框内渲染成 `Kind ×N` chips。 */
  chips: Array<{ count: number; kind: string }>;
  /** 是否折叠态（成员已隐藏，只剩标题框）。 */
  collapsed: boolean;
  /** 是否连通分量组（cc:*）。 */
  isCc: boolean;
  /** 父组 id（顶层为空串）。 */
  parentId: string;
  /** 嵌套层级（顶层组 = 0）。 */
  depth: number;
  /** 左上角 x（绝对坐标）。 */
  x: number;
  /** 左上角 y（绝对坐标）。 */
  y: number;
  /** 宽。 */
  w: number;
  /** 高。 */
  h: number;
}

/** ELK 布局结果（比 GraphLayout 多一层分组容器）。 */
export interface ElkLayoutResult extends GraphLayout {
  /** 分组容器（按深度排序：父组在前，子组压在上面）。 */
  groups: PositionedGroup[];
}

/** 布局参数。 */
export interface ElkLayoutOptions {
  /**
   * 容器宽高比（宽/高）。原版把 ResizeObserver 量到的画布宽高比喂给 elk.aspectRatio
   * （GraphCanvas-*.js 的 setAspectRatio），宽屏时整图会排得更扁 ⇒ 同样的数据 fit
   * 出来的百分比更高。缺省 1.5（原版默认值）。
   */
  aspectRatio?: number;
  /** 节点宽（默认 260，对齐原版 lt）。 */
  nodeWidth?: number;
  /** 节点高（默认 80，对齐原版 ao）。 */
  nodeHeight?: number;
  /**
   * 折叠的分组 id。
   *
   * 折叠组不喂成员（原版 H()：折叠组 children 为空 + 固定 360×60）。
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

/** 节点尺寸：对齐原版 GraphCanvas（nodeWidth=260 / nodeHeight=80）。 */
const NODE_W = 260;
const NODE_H = 80;
/** 组框最小宽（原版 Ve）。 */
const GROUP_MIN_W = 360;
/** 组框最小高（原版 xn）。 */
const GROUP_MIN_H = 120;
/** 折叠组固定高（原版 Mn）。 */
const GROUP_COLLAPSED_H = 60;
/** 组框内边距（顶部留给组标题）。 */
const GROUP_PADDING = '[top=30,left=10,bottom=10,right=10]';

/** 根布局参数（对齐原版：根用 rectpacking 铺开各命名空间组）。 */
const ROOT_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'rectpacking',
  // 注意：aspectRatio 由 buildRootOptions() 按容器宽高覆盖（原版 ResizeObserver 同款）。
  'elk.aspectRatio': '1.5',
  'elk.padding': '[top=20,left=20,bottom=20,right=20]',
  'elk.spacing.nodeNode': '40',
};

/** 带边的组用 layered 布局（原版 H() 的 _ 分支）。 */
const GROUP_LAYERED_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.spacing.nodeNode': '40',
  'elk.layered.spacing.nodeNodeBetweenLayers': '60',
  'elk.edgeRouting': 'SPLINES',
  'partitioning.activate': 'true',
  'elk.padding': GROUP_PADDING,
};

/** 不带边的组用 rectpacking 铺成员（原版 H() 的 else 分支）。 */
const GROUP_PACKING_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'rectpacking',
  'elk.rectpacking.widthApproximation.optimizationGoal': 'ASPECT_RATIO_DRIVEN',
  'elk.spacing.nodeNode': '20',
  'elk.padding': GROUP_PADDING,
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
 * 组装 ELK 图：根 → [命名空间组 → [连通分量组 → 对象]] + 顶层散节点。
 *
 * 原版口径：
 *   · 组 ⇒ 容器（children 递归）；
 *   · 对象 ⇒ 叶子节点；
 *   · 边挂在**自己所在的最深组**上（原版只有连通分量组带 edges）；
 *   · 折叠组 ⇒ 空 children + 固定尺寸。
 */
function buildElkGraph(
  nodes: GraphNode[],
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

  const groupMeta = new Map<string, GroupMeta>();
  const collapsedIds = new Set(options.collapsedGroups);
  // 折叠组的全部叶子：既不参与布局，也不能落成顶层散节点或悬空边。
  const hiddenLeaves = new Set<string>();
  // 已被某个组收编的对象（避免在根上重复出现）。
  const grouped = new Set<string>();

  /** 递归构造一个组的 ELK 容器节点。 */
  const buildGroup = (group: GraphNode): ElkGraphNode => {
    const elkId = `group:${group.id}`;
    const childIds = new Set<string>();
    const children: ElkGraphNode[] = [];

    for (const child of group.nodes ?? []) {
      if (isGroupNode(child)) {
        children.push(buildGroup(child));
        const subLeafIds: string[] = [];
        collectLeafIds(child, subLeafIds);
        for (const id of subLeafIds) childIds.add(id);
        continue;
      }
      children.push({
        height: nodeH,
        id: child.id,
        layoutOptions: {
          'partitioning.partition': String(-(child.weight ?? 500)),
        },
        width: nodeW,
      });
      childIds.add(child.id);
      grouped.add(child.id);
    }

    const collapsed = collapsedIds.has(group.id);
    groupMeta.set(elkId, {
      chips: directKindSummary(group),
      collapsed,
      count: childCount(group),
      isCc: group.id.startsWith('cc:'),
      label: group.label,
      subtitle: group.groupSubtitle ?? group.subtitle,
    });

    if (collapsed) {
      for (const id of childIds) hiddenLeaves.add(id);
      return {
        children: [],
        height: GROUP_COLLAPSED_H,
        id: elkId,
        layoutOptions: {
          'elk.algorithm': 'rectpacking',
          'elk.padding': '[top=0,left=0,bottom=0,right=0]',
        },
        width: GROUP_MIN_W,
      };
    }

    // 组内边（原版：只有连通分量组自带 edges，命名空间组不带 ⇒ 不声明跨子组的边）。
    const groupEdges = (group.edges ?? [])
      .filter((e) => childIds.has(e.source) && childIds.has(e.target))
      .map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] }));

    // 初始高度取组框最小高（120）而不是 400：ELK rectpacking 会按子节点
    // 实际占用把组框撑到所需高度（1 卡 120、2 卡 220…）；写 400 时 ELK 不会
    // 收缩，所有展开组都保持 400 高 ⇒ 整图纵向多出约 20%（实测 2560 vs 原版 2130
    // 世界单位，fit 缩放 0.327 vs 原版 0.379）。
    return {
      children,
      edges: groupEdges,
      height: GROUP_MIN_H,
      id: elkId,
      layoutOptions:
        groupEdges.length > 0 ? GROUP_LAYERED_OPTIONS : GROUP_PACKING_OPTIONS,
      width: GROUP_MIN_W,
    };
  };

  const containers: ElkGraphNode[] = groupsTree
    .filter((g) => g.nodes?.length)
    .map((g) => buildGroup(g));

  const loose: ElkGraphNode[] = nodes
    .filter((n) => !grouped.has(n.id) && !hiddenLeaves.has(n.id))
    .map((n) => ({
      height: nodeH,
      id: n.id,
      layoutOptions: {
        'partitioning.partition': String(-(n.weight ?? 500)),
      },
      width: nodeW,
    }));

  return {
    graph: {
      children: [...containers, ...loose],
      edges: [],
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

  /** 子节点相对父容器的外接框（相对父容器原点）。 */
  const childExtent = (
    owner: ElkGraphNode,
  ): { bottom: number; right: number } => {
    let right = 0;
    let bottom = 0;
    const visit = (node: ElkGraphNode) => {
      for (const child of node.children ?? []) {
        right = Math.max(right, (child.x ?? 0) + (child.width ?? 0));
        bottom = Math.max(bottom, (child.y ?? 0) + (child.height ?? 0));
        visit(child);
      }
    };
    visit(owner);
    return { bottom, right };
  };

  /**
   * 递归摊平：容器 ⇒ 分组框；叶子 ⇒ 对象卡片。
   *
   * 组的尺寸按原版 D() 回算：展开组 = max(ELK 尺寸, 子节点外接框 + 20,
   * 最小宽高)；折叠组 = 固定 360×60。
   */
  const walk = (
    owner: ElkGraphNode,
    dx: number,
    dy: number,
    depth: number,
    parentId: string,
  ) => {
    for (const child of owner.children ?? []) {
      const absX = dx + (child.x ?? 0);
      const absY = dy + (child.y ?? 0);
      const info = meta.groupMeta.get(child.id);

      if (info) {
        const groupId = child.id.replace(/^group:/, '');
        const { bottom, right } = childExtent(child);
        const w = info.collapsed
          ? Math.max(child.width ?? 0, GROUP_MIN_W)
          : Math.max(child.width ?? 0, right + 20, GROUP_MIN_W);
        const h = info.collapsed
          ? GROUP_COLLAPSED_H
          : Math.max(child.height ?? 0, bottom + 20, GROUP_MIN_H);
        groups.push({
          chips: info.chips,
          collapsed: info.collapsed,
          count: info.count,
          depth,
          h,
          id: groupId,
          isCc: info.isCc,
          label: info.label,
          parentId,
          subtitle: info.subtitle,
          w,
          x: absX,
          y: absY,
        });
        // 边由 walk(child, ...) 结束时统一 pushEdges 一次；这里不能再推，
        // 否则组内每条边都会被渲染两遍（实测 27 条变 54 条）。
        walk(child, absX, absY, depth + 1, groupId);
        continue;
      }

      // 顶层散节点：不分组（groupsTree 为空）或该对象不属于任何组时，ELK 把它
      // 直接挂在根下 —— 既没有 children，也不在 groupMeta 里。
      const loose = meta.nodeById.get(child.id);
      if (!loose) continue;
      positioned.push({
        h: child.height ?? NODE_H,
        id: child.id,
        layer: 0,
        node: loose,
        tone: kindTone(loose.kind),
        w: child.width ?? NODE_W,
        x: absX,
        y: absY,
      });
    }
    pushEdges(owner, dx, dy);
  };

  walk(graph, 0, 0, 0, '');

  // 父组在前、子组在后 ⇒ 子组压住父组之上。
  groups.sort((a, b) => a.depth - b.depth || a.y - b.y || a.x - b.x);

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
 * @param groupsTree groupByMode() 产出的分组树（嵌套：命名空间组 → 连通分量组）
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
  const { graph, groupMeta } = buildElkGraph(nodes, groupsTree, options);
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
