<script setup lang="ts">
import type { CapabilityResult } from './capability';
import type { FetchError } from './dataErrors';
import type {
  DataSource,
  DataSourceGroup,
  GraphEdge,
  GraphNode,
  GroupMode,
} from './graph';
import type { ElkLayoutResult } from './layout-elk';
import type { CacheStatusProbe, RawCacheStatusItem } from './sourceMeta';
import type { ObjStatus } from './status';

/**
 * 资源全景图（K8s 资源关系视图），口径对齐原版 v4.3.7.1 的
 * 「资源 / 资源全景图」页面：
 *
 * · 取数：GET /api/cluster.kubuddy.cn/v4/cluster-cache（缓存项里的 K8s
 *   对象在 data 字段）；缓存为空时用 /cluster-cache/direct 直连兜底。
 * · 工具条：数据源（多选弹层）/ 集群 / 命名空间 / 分组方式（命名空间·实例·节点）
 *   / 状态（正常·警告·错误）/ 关系类别（n/8 弹层）/ 搜索 / 刷新。
 * · 画布：左侧分组树（可全部展开·折叠）+ 右侧 SVG 关系画布（节点按健康状态
 *   着色）+ 缩略图 + 「适应屏幕 / 100% / 居中」控件。
 * · 详情抽屉：元数据 / 状态（最近事件 + Kind 专属信息）/ YAML / 相关（上游·下游）。
 *
 * 与原版的差异：原版把分组画在 vue-flow 画布上（组节点包住对象节点）；
 * 本实现保留「左树 + 右图」的可读布局，分组语义、控件与文案与原版一致。
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { refDebounced } from '@vueuse/core';

import { ElMessage } from '#/adapter/element-plus';
import {
  getCacheStatus,
  getClusterNamespaceTree,
  listClusterCache,
  listK8sObjectDirectly,
  selectCluster,
  unwrapList,
} from '#/api/core/cluster';
import { createLogger } from '#/utils/logger';
import DetailPanel from '#/views/_shared/DetailPanel.vue';
import DebugContainerDialog from '#/views/k8s/resource/components/DebugContainerDialog.vue';
import RestartWorkloadDialog from '#/views/k8s/resource/components/RestartWorkloadDialog.vue';
import { objectDetailPath, podExecPath } from '#/views/k8s/resource/helpers';

import { isUnavailable, probeCapabilities } from './capability';
import NodeContextMenu from './components/NodeContextMenu.vue';
import ScaleDialog from './components/ScaleDialog.vue';
import {
  dedupeErrors,
  errorStatus,
  notCachedHint,
  toFetchError,
} from './dataErrors';
import {
  buildEdges,
  collectExpandedByDefault,
  countLeaves,
  crdSources,
  DATA_SOURCE_GROUPS,
  dedupeNodes,
  defaultSourceIds,
  expandByContext,
  groupByMode,
  kindSummary,
  layoutGraph,
  selectRenderSubset,
  toNode,
  toYaml,
  truncate,
} from './graph';
import { layoutWithElk } from './layout-elk';
import {
  DEFAULT_RELATION_CATEGORIES,
  RELATION_CATEGORIES,
  RELATION_RULES,
} from './relations';
import { canScale } from './scale';
import { buildCacheStatusFlags, sourceKey } from './sourceMeta';
import { objectStatus, worstStatus } from './status';
import { GENERIC_HINT, statusDetails } from './statusDetails';

defineOptions({ name: 'KubernetesResourceMap' });

const log = createLogger('view.resource-map');

/**
 * 深链读写用。原版口径（从 30895 线上 bundle 取证）：`clusterId` / `namespaces` /
 * `sources` / `groupBy`(namespace|instance|node) / `selectedNodeId`；原版有关系类别
 * 筛选（GraphCanvas 的 relationCategories prop）但不写进 URL ⇒ `relCats` 是本复刻端扩展。
 * 读取兼容本端旧链接的 `group` / `node`。 */
const route = useRoute();
const router = useRouter();

/**
 * 画布渲染的崩溃安全阀（超出按关联度裁剪，并如实回报裁掉的数量）。
 *
 * 注意：上游 Kuboard v4 原版**没有**这个截断，全量交给 elkjs 布局。这里的
 * 4000 是复刻端为防浏览器卡死/worker 内存爆掉的**有意偏差**——正常集群规模
 * 不会碰到；真触发时画布会显示「另有 N 个未渲染」的提示。
 */
const MAX_RENDER_NODES = 4000;

/** 关系数超过该阈值时，边标签只显示与选中对象相关的那些。 */
const EDGE_LABEL_LIMIT = 60;

/** 最近事件最多展示的条数。 */
const EVENT_LIMIT = 10;

/**
 * 画布缩放下限。
 *
 * ELK 复合布局的大图包围盒可达 15000×11000（实测 1279 节点 / 37 个分组容器
 * 时是 15534×11181），1600×900 窗口里要缩到 ≈0.06 才装得下 ⇒ 沿用 0.15 会
 * 让「适应屏幕」只显示左上角一块、右侧大片空白。下限取 0.02 保证大图能整体
 * 入屏，同时仍挡住「缩到看不见」。
 */
const MIN_ZOOM = 0.02;

/**
 * 视口语义（对齐原版 GraphCanvas-C2k9xXte.js）：
 *   - 只认两种模式 fit / 100%，记忆在 localStorage，键名与原版一致；
 *   - fitView 的 padding 是**比例**（原版 fitView({padding:.2, duration:300})，150ms 防抖）。
 *
 * 另外一条是 KuBuddy 自己的口径（原版没有）：自动 fit 如果低于 AUTO_FIT_READABLE_ZOOM，
 * 首屏直接给 100%。实测 43 · 7 命名空间 · 257 节点时数学 fit 只有 13–14%（节点 26×6px、
 * 12px 字降成 1.6px），原版没有「小到看不清也硬塞」的默认值，我们也不塞。
 */
const VIEWPORT_MODE_KEY = 'kuboard-resource-map-viewport-mode';
const MINIMAP_VISIBLE_KEY = 'kuboard-resource-map-minimap';
const FIT_PADDING_RATIO = 0.2;
const AUTO_FIT_READABLE_ZOOM = 0.35;

/** 左树收起态（既定增强：原版无侧树；收起后把 340px 还给画布）。 */
const TREE_COLLAPSED_KEY = 'kuboard-resource-map-tree-collapsed';
const treeCollapsed = ref(false);
try {
  treeCollapsed.value = localStorage.getItem(TREE_COLLAPSED_KEY) === '1';
} catch {
  // 隐私模式：默认展开
}

function toggleTreeCollapsed() {
  treeCollapsed.value = !treeCollapsed.value;
  try {
    localStorage.setItem(TREE_COLLAPSED_KEY, treeCollapsed.value ? '1' : '0');
  } catch {
    // 同上
  }
}

/** 视口模式（持久化；原版同键名同取值域）。 */
const viewportMode = ref<'100%' | 'fit'>('fit');
try {
  viewportMode.value =
    localStorage.getItem(VIEWPORT_MODE_KEY) === '100%' ? '100%' : 'fit';
} catch {
  // 隐私模式禁用 localStorage ⇒ 用内存态，不影响功能
}

function persistViewportMode(mode: '100%' | 'fit') {
  viewportMode.value = mode;
  try {
    localStorage.setItem(VIEWPORT_MODE_KEY, mode);
  } catch {
    // 同上：存不进去不阻塞
  }
}

/** 集群选项（标识用 metadata.uid）。 */
interface ClusterOpt {
  /** 集群 uid。 */
  uid: string;
  /** 集群名。 */
  name: string;
}

/** 左侧树的行数据。 */
interface TreeRow {
  /** Kind×N 摘要。 */
  chips: Array<{ count: number; kind: string }>;
  /** 组内对象数量。 */
  count: number;
  /** 树节点 id。 */
  id: string;
  /** 是否是分组节点。 */
  isGroup: boolean;
  /** 副标题。 */
  kindText: string;
  /** 显示名。 */
  label: string;
  /** 命名空间。 */
  namespace: string;
  /** 真实对象节点 id（分组节点为空串）。 */
  nodeId: string;
  /** 健康状态。 */
  status: ObjStatus;
  /** 子节点。 */
  children?: TreeRow[];
}

/** 关联关系条目（详情抽屉「相关」用）。 */
interface RelationRow {
  /** 关系类别。 */
  category: string;
  /** 唯一键。 */
  key: string;
  /** 关系标签（Owner / Selector / …）。 */
  label: string;
  /** 对端名称。 */
  name: string;
  /** 对端节点 id。 */
  otherId: string;
  /** 对端副标题。 */
  sub: string;
}

/* ------------------------------------------------------------------ */
/* 状态                                                                */
/* ------------------------------------------------------------------ */

const clusters = ref<ClusterOpt[]>([]);
const clusterId = ref('');
const selectedSources = ref<string[]>(defaultSourceIds());
const enabledCategories = ref<string[]>([...DEFAULT_RELATION_CATEGORIES]);
const namespaces = ref<string[]>([]);

/**
 * 数据源元信息：对象计数 + 「是否已缓存」。
 *
 * 原版数据源弹层里每一项都带对象数量（容器组 165 / ConfigMap 158 …），并把
 * 集群没同步的资源直接标「未缓存」（取也只会拿到空）。复刻此前只有名称与
 * 勾选态，用户看不出「这个源为什么是空的」。
 *
 * 两份元信息来自两个接口，任一失败都降级为「不显示数字 / 一律按已缓存」，
 * 不能用失败结果把整张表染成未缓存。
 */
/** 「是否已缓存」旗标表（缺键 = 未知 ⇒ 按已缓存，不误标「未缓存」）。 */
const cachedSourceFlags = ref<Map<string, boolean>>(new Map());

/**
 * 只取「未缓存清单」。
 *
 * ⚠️ 计数**不**走服务端（原版也不调 cache-data-count，见 RESOURCEMAP-DESIGN §7）：
 * 服务端计数是集群级的，不随命名空间筛选变化，会和画布上的节点数对不上。
 * 原版口径 = 该源已加载的节点数，这里照做。
 */
/** 数据源弹层是否打开（打开时才探「未缓存」，与原版按需拉取一致）。 */
const sourcePickerVisible = ref(false);

/** cache-status 探测缓存：`${clusterId}|${key}` → 该 Kind 在集群上的缓存条目。 */
const cacheProbeCache = new Map<string, RawCacheStatusItem[]>();

/** 一次探测的并发上限：源种类可能上百（含 CRD），避免同时打爆后端。 */
const CACHE_PROBE_CONCURRENCY = 6;

/**
 * 逐 Kind 探「是否已缓存」。
 *
 * 对齐原版（2026-12-10 在 demo v4.3.7.2 实测）：数据源弹层里每个 Kind 各打一次
 * `cache-status?apiGroup=&resource=<kind>`，返回的 items 里**没有当前集群**
 * 就把这一类标成 `Not cached`（例：apps/replicasets 回 items:[]）。
 *
 * 与旧实现的差别：旧实现用 `cache-resources`（跨集群的全局清单）判定，会把
 * 别的集群的缓存算成当前集群有缓存 ⇒ 未缓存标记漏报。
 *
 * 降级：某类请求失败 ⇒ 这一类不进集合（调用侧按「未知即已缓存」，不误判）；
 * 全部失败 ⇒ 集合为空 ⇒ 同样全部按已缓存。
 */
async function probeUncached(cid: string) {
  if (!cid) {
    cachedSourceFlags.value = new Map();
    return;
  }
  const queue = allSources.value
    .filter((s) => s.resource)
    .map((s) => ({
      apiGroup: s.apiGroup,
      key: sourceKey(s.apiGroup, s.resource),
      resource: s.resource,
    }));
  const probes: CacheStatusProbe[] = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < queue.length) {
      const item = queue[cursor];
      cursor += 1;
      // noUncheckedIndexedAccess：取到的可能是 undefined，直接结束这个 worker。
      if (!item) return;
      const cacheKey = `${cid}|${item.key}`;
      const hit = cacheProbeCache.get(cacheKey);
      if (hit) {
        probes.push({ items: hit, key: item.key });
      } else {
        try {
          const res: any = await getCacheStatus({
            apiGroup: item.apiGroup,
            resource: item.resource,
          });
          const items: RawCacheStatusItem[] = Array.isArray(res?.items)
            ? res.items
            : [];
          cacheProbeCache.set(cacheKey, items);
          probes.push({ items, key: item.key });
        } catch {
          probes.push({ failed: true, key: item.key });
        }
      }
    }
  };
  const workerCount = Math.min(CACHE_PROBE_CONCURRENCY, queue.length);
  await Promise.all(Array.from({ length: workerCount }, worker));
  cachedSourceFlags.value = buildCacheStatusFlags(cid, probes);
}

/**
 * 数据源弹层的元信息入口。
 *
 * 计数不走服务端（原版弹层计数 = 图上已加载对象数，见下方 loadedCounts）；
 * 「未缓存」按需探测：弹层打开时（watch sourcePickerVisible）逐 Kind 拉
 * cache-status，避免每次页面加载都打几十个请求。
 */
async function loadSourceMeta(cid: string) {
  cachedSourceFlags.value = new Map();
  if (cid && sourcePickerVisible.value) await probeUncached(cid);
}

/**
 * 「源 → 已加载对象数」（原版 count 口径）。
 *
 * 预聚合一次，避免弹层里每个源、每次渲染都过滤一遍 rawNodes
 * （图大时那是 O(源数 × 节点数)）。
 */
const loadedCounts = computed(() => {
  const map = new Map<string, number>();
  for (const n of rawNodes.value) {
    map.set(n.sourceId, (map.get(n.sourceId) ?? 0) + 1);
  }
  return map;
});

/** 弹层里单个源的元信息（已加载数 + 未缓存）。 */
function metaOf(s: DataSource) {
  // 缺键（未探测 / 探测失败）⇒ 按已缓存处理，接口抖一下不该把整表标「未缓存」。
  const cached =
    cachedSourceFlags.value.get(sourceKey(s.apiGroup, s.resource)) ?? true;
  return { cached, count: loadedCounts.value.get(s.resource) ?? 0 };
}

/** 集群能力（Gateway API / JobSet），null = 还没探测。 */
const capabilities = ref<CapabilityResult | null>(null);
/** 能力结果按集群缓存，切集群才重探。 */
const capabilityCache = new Map<string, CapabilityResult>();

/**
 * 探测集群能力（对齐原版：缓存 → 直连 → 只认 404）。
 *
 * 只取 1 条（pageSize: 1）—— 只关心「能不能取到」，不拉数据。
 */
async function loadCapabilities(cid: string) {
  if (!cid) {
    capabilities.value = null;
    return;
  }
  const hit = capabilityCache.get(cid);
  if (hit) {
    capabilities.value = hit;
    return;
  }
  const caps = await probeCapabilities({
    cached: (apiGroup, resource, namespaced) =>
      listClusterCache({
        apiGroup,
        clusterId: cid,
        namespaced: namespaced ? 'true' : 'false',
        pageNum: 1,
        pageSize: 1,
        resource,
      }).then((res: any) => unwrapList(res)),
    direct: (apiGroup, resource, _namespaced, namespace) =>
      listK8sObjectDirectly({
        apiVersion: apiGroup ? `${apiGroup}/v1` : 'v1',
        clusterId: cid,
        namespace,
        resource,
      }),
  }).catch(() => null);
  if (caps) capabilityCache.set(cid, caps);
  capabilities.value = caps;
}

/** 取数失败（403 / 其它），工具条横幅用。 */
const fetchErrors = ref<FetchError[]>([]);

/** 当前被勾选、但集群没缓存的源（「未缓存」提示用）。 */
const uncachedSelected = computed(() =>
  allSources.value
    .filter(
      (s) =>
        selectedSources.value.includes(s.resource) &&
        metaOf(s).cached === false,
    )
    .map((s) => s.resource),
);

/** 无权限的取数失败。 */
const permissionErrors = computed(() =>
  fetchErrors.value.filter((e) => e.kind === 'forbidden'),
);

/** 其它取数失败。 */
const otherErrors = computed(() =>
  fetchErrors.value.filter((e) => e.kind !== 'forbidden'),
);

/** 横幅是否显示。 */
const bannerVisible = computed(
  () =>
    uncachedSelected.value.length > 0 ||
    permissionErrors.value.length > 0 ||
    otherErrors.value.length > 0 ||
    !!errorMsg.value,
);

/** 横幅标题（对齐原版：一眼看出「哪一类」没加载出来）。 */
const bannerSummary = computed(() => {
  const parts: string[] = [];
  const perm = permissionErrors.value.length;
  const other = otherErrors.value.length;
  const uncached = uncachedSelected.value.length;
  if (perm > 0) parts.push(`${perm} 项无权限`);
  if (other > 0) parts.push(`${other} 项加载失败`);
  if (uncached > 0) parts.push(`${uncached} 项未缓存`);
  return parts.join(' / ') || '部分数据未加载';
});

/** 某个源是否因无权限而禁用（原版 SourcePicker 的 disabled 口径）。 */
function isSourceForbidden(s: DataSource): boolean {
  return permissionErrors.value.some((e) => e.resource === s.resource);
}

/** 横幅明细（tooltip 里按行展开）。 */
const bannerDetail = computed(() =>
  [
    ...(errorMsg.value ? [errorMsg.value] : []),
    notCachedHint(uncachedSelected.value),
    ...permissionErrors.value.map((e) => e.message),
    ...otherErrors.value.map((e) => e.message),
  ]
    .filter(Boolean)
    .join('\n'),
);

/** 组内是否「部分勾选」（原版组标题的 indeterminate 半选态）。 */
function groupIndeterminate(g: DataSourceGroup): boolean {
  if (g.sources.length === 0) return false;
  const hit = g.sources.filter((s) =>
    selectedSources.value.includes(s.resource),
  ).length;
  return hit > 0 && hit < g.sources.length;
}
const keyword = ref('');
/** 去抖后的名称过滤（避免大图上每敲一个字符就重建整棵树）。 */
const keywordDebounced = refDebounced(keyword, 250);
const namespaceFilter = ref<string[]>([]);
const statusFilter = ref<ObjStatus[]>([]);
/** 状态筛选的合法取值（URL `status` 参数只认这三个）。 */
const OBJ_STATUSES = new Set<ObjStatus>(['error', 'success', 'warning']);
const groupMode = ref<GroupMode>('namespace');
/** 数据源弹层里的搜索词。 */
const sourceKeyword = ref('');
/** 「自定义资源」组的源：运行时由集群里的 CRD 生成（原版同）。 */
const crdSourceList = ref<DataSource[]>([]);

/**
 * 数据源分组（8 组；最后一组由 CRD 动态填充）。
 *
 * 能力过滤对齐原版：集群没装 Gateway API ⇒ 整个 Gateway (Beta) 组不展示；
 * 没装 JobSet CRD ⇒ 工作负载组里那一项不展示。探测结果为空（还没探完）
 * 时一律按「有」处理，避免首帧闪一下再出现。
 */
const sourceGroups = computed(() =>
  DATA_SOURCE_GROUPS.map((g) =>
    g.id === 'customresource' ? { ...g, sources: crdSourceList.value } : g,
  )
    .filter(
      (g) =>
        !(
          g.id === 'gateway-beta' &&
          isUnavailable(capabilities.value, 'gateway')
        ),
    )
    .map((g) =>
      g.id === 'workloads' && isUnavailable(capabilities.value, 'jobset')
        ? { ...g, sources: g.sources.filter((s) => s.resource !== 'jobsets') }
        : g,
    ),
);

/** 全部数据源（静态 48 项 + CRD 动态项）。 */
const allSources = computed(() => sourceGroups.value.flatMap((g) => g.sources));

/** 取数序号：响应乱序时只认最后一次（防过期覆盖）。 */
let loadSeq = 0;

const loading = ref(false);
const errorMsg = ref('');
const rawNodes = ref<GraphNode[]>([]);
const selectedId = ref('');
const drawerVisible = ref(false);
const detailTab = ref('meta');
/** 树数据版本号（重新取数或展开状态变化后强制重建 el-tree）。 */
const treeKey = ref(0);
/** 全部展开 / 折叠（null = 按默认规则）。 */
const expandAll = ref<boolean | null>(null);

/** 最近事件。 */
const events = ref<any[]>([]);
const eventsLoading = ref(false);

/* ------------------------------------------------------------------ */
/* 取数                                                                */
/* ------------------------------------------------------------------ */

/**
 * 拉可访问集群。
 *
 * 原版资源全景图的集群下拉是 `KbSelectCluster` + `ready-status-only`，
 * 取数口是 `cluster-cache/select-cluster`（只返回 import_status=success 且
 * cache_health_status=ready 的集群）—— 不是通用的 `/cluster` 列表。
 * 用通用列表会把不可用集群也放进下拉，选它必然整图空白。
 */
async function loadClusters() {
  try {
    // readyStatusOnly=true 与原版 KbSelectCluster(readyStatusOnly) 一致：
    // 只把 ready 的集群放进下拉，避免选中不可用集群后整图空白。
    const res: any = await selectCluster({ readyStatusOnly: true });
    const list = Array.isArray(res) ? res : (unwrapList(res) as any[]);
    const opts: ClusterOpt[] = [];
    for (const c of list as any[]) {
      const uid = String(c?.id ?? '');
      if (!uid) continue;
      opts.push({ name: String(c?.name ?? uid), uid });
    }
    clusters.value = opts;
    // 原版 Toolbar：可访问集群恰好 1 个 ⇒ 自动选中（并全选命名空间）。
    if (!clusterId.value && opts.length === 1 && opts[0])
      clusterId.value = opts[0].uid;
  } catch {
    clusters.value = [];
  }
}

/**
 * 拉「当前集群可见的命名空间」。
 *
 * 原版 `useAuthorizedScopes` 用 cluster-namespace-tree（pods + rbac roles
 * 两次取并集）构造 `namespacesByCluster`，命名空间下拉就来自它 —— 因此
 * 「没有勾选数据源的命名空间」也会出现在下拉里。复刻此前用已加载对象反推，
 * 会漏掉这类命名空间。
 */
/** 命名空间取数序号（切集群时丢弃过期响应）。 */
let nsLoadSeq = 0;

async function loadNamespaces(cid: string) {
  // 换集群时先清空：否则新集群两次树请求都失败时，下拉会残留上一个集群的
  // 命名空间（还带着旧集群的 clusterId，选中必然查不到数据）。
  namespaces.value = [];
  const seq = ++nsLoadSeq;
  if (!cid) return;
  const set = new Set<string>();
  const queries = [
    { apiGroupName: '', resource: 'pods' },
    { apiGroupName: 'rbac.authorization.k8s.io', resource: 'roles' },
  ];
  for (const q of queries) {
    try {
      const res: any = await getClusterNamespaceTree({
        ...q,
        namespaced: true,
      });
      const items: any[] = res?.treeItems ?? [];
      const hit =
        items.find((it: any) => it?.id === cid) ??
        (items.length === 1 ? items[0] : null);
      for (const ch of hit?.children ?? []) {
        if (ch?.name) set.add(String(ch.name));
      }
    } catch {
      // 单个 apiGroup 取数失败不影响另一个（原版两路 Promise.all + catch(null)）
    }
  }
  // 丢弃过期响应：切集群后旧请求才返回时不能覆盖新集群的结果。
  if (seq !== nsLoadSeq) return;
  namespaces.value = [...set].toSorted();
}

/** 走集群缓存分页拉某一种资源的全部对象。 */
async function fetchFromCache(src: DataSource, cid: string): Promise<any[]> {
  const out: any[] = [];
  const pageSize = 200;
  let page = 1;
  while (page <= 50) {
    const res: any = await listClusterCache({
      aliveType: 'alive',
      apiGroup: src.apiGroup,
      clusterId: cid,
      namespaced: src.namespaced ? 'true' : 'false',
      orderBy: 'name,asc',
      pageNum: page,
      pageSize,
      resource: src.resource,
    });
    out.push(...unwrapList(res));
    const total = Number(res?.total ?? 0);
    page += 1;
    if (out.length >= total) break;
  }
  return out;
}

/**
 * 直连失败时可回退的 apiVersion（对齐原版：只回退网络组）。
 *
 * 老集群（≤1.21）的 Ingress 还在 v1beta1，只查 v1 会让整组空白；别的组不做
 * 回退，避免把 404 变成一串无效请求。
 */
const DIRECT_FALLBACK: Record<string, string> = {
  'networking.k8s.io/v1': 'networking.k8s.io/v1beta1',
};

/**
 * 直连取数 + 版本回退。
 *
 * 403 **不回退**：没权限换版本还是没权限，回退只会把权限问题掩盖成「资源为空」。
 */
async function fetchDirectWithFallback(
  src: DataSource,
  cid: string,
): Promise<any[]> {
  try {
    return await fetchDirect(src, cid);
  } catch (error) {
    const alt = DIRECT_FALLBACK[src.apiVersion];
    if (!alt || errorStatus(error) === 403) throw error;
    log.warn(`直连降级 ${src.resource}: ${src.apiVersion} → ${alt}`);
    return await fetchDirect({ ...src, apiVersion: alt }, cid);
  }
}

/** 直连 apiserver 兜底（namespace='*' 表示全部命名空间）。 */
async function fetchDirect(src: DataSource, cid: string): Promise<any[]> {
  const res: any = await listK8sObjectDirectly({
    apiVersion: src.apiVersion,
    clusterId: cid,
    namespace: src.namespaced ? '*' : '',
    resource: src.resource,
  });
  return res?.list ?? [];
}

/** 取 CRD 用的数据源描述（集群级对象）。 */
const CRD_SOURCE: DataSource = {
  apiGroup: 'apiextensions.k8s.io',
  apiVersion: 'apiextensions.k8s.io/v1',
  defaultChecked: false,
  label: 'CustomResourceDefinition',
  namespaced: false,
  resource: 'customresourcedefinitions',
};

/**
 * 拉集群里的 CRD → 生成「自定义资源」组的数据源。
 *
 * 对齐原版 `p()`：只读集群缓存（不发直连请求），因此「同步没覆盖到的
 * CRD」不会出现在这里 —— 与原版口径一致。
 */
async function loadCRDSources(cid: string) {
  crdSourceList.value = [];
  if (!cid) return;
  try {
    crdSourceList.value = crdSources(await fetchFromCache(CRD_SOURCE, cid));
  } catch {
    crdSourceList.value = [];
  }
  // 换集群后 CRD 集合变了 ⇒ 清掉已经不存在的勾选项，否则会一直取不到数。
  const avail = new Set(allSources.value.map((s) => s.resource));
  const next = selectedSources.value.filter((id) => avail.has(id));
  if (next.length !== selectedSources.value.length) {
    selectedSources.value = next;
  }
}

/** 按已勾选的数据源取数 → 节点列表。 */
async function load() {
  const cid = clusterId.value;
  if (!cid) {
    rawNodes.value = [];
    return;
  }
  const seq = ++loadSeq;
  loading.value = true;
  errorMsg.value = '';
  try {
    const sources = allSources.value.filter((s) =>
      selectedSources.value.includes(s.resource),
    );
    // 取数失败要**分类**而不是吞掉：「没权限 / 加载失败」和「本来就没有」对
    // 用户意味着完全不同的动作（见 dataErrors.ts 的说明）。
    const failures: FetchError[] = [];
    const results = await Promise.all(
      sources.map(async (src) => {
        try {
          const cached = await fetchFromCache(src, cid);
          if (cached.length > 0) return { items: cached, src };
          const items = await fetchDirectWithFallback(src, cid);
          return { items, src };
        } catch (error) {
          failures.push(toFetchError(error, src.resource));
          return { items: [] as any[], src };
        }
      }),
    );
    if (seq === loadSeq) fetchErrors.value = dedupeErrors(failures);

    const nodes: GraphNode[] = [];
    const nsSet = new Set<string>();
    for (const { items, src } of results) {
      for (const item of items) {
        const node = toNode(item, src.resource, cid);
        if (!node) continue;
        nodes.push(node);
        if (node.namespace) nsSet.add(node.namespace);
      }
    }
    if (seq !== loadSeq) return;
    rawNodes.value = dedupeNodes(nodes);
    // 树接口已给出可见命名空间时以它为准（含未勾选数据源的空命名空间）；
    // 树取不到（如无权限/接口失败）才退化为按已加载对象反推。
    if (namespaces.value.length === 0) {
      namespaces.value = [...nsSet].toSorted();
    }
    selectedId.value = '';
    drawerVisible.value = false;
    treeKey.value += 1;
  } catch (error) {
    if (seq !== loadSeq) return;
    errorMsg.value = `加载资源失败：${String(error)}`;
    rawNodes.value = [];
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

/* ------------------------------------------------------------------ */
/* 图谱计算                                                            */
/* ------------------------------------------------------------------ */

/** 当前启用的关系规则。 */
const activeRules = computed(() =>
  RELATION_RULES.filter((r) => enabledCategories.value.includes(r.category)),
);

/** 对象 id → 健康状态。 */
const statusById = computed(() => {
  const map = new Map<string, ObjStatus>();
  for (const n of rawNodes.value) map.set(n.id, objectStatus(n.kubeObject));
  return map;
});

/**
 * 全量关系边。
 *
 * 只在「节点集合」或「启用的关系类别」变化时重算 ⇒ 名称/命名空间过滤
 * 时不再重复跑谓词（打字不卡）。
 */
const allEdges = computed<GraphEdge[]>(() =>
  buildEdges(rawNodes.value, activeRules.value),
);

/**
 * 名称 / 命名空间 / 状态过滤后的节点。
 *
 * 状态过滤对齐原版语义：先取命中对象，再保留它们所在的连通分量（否则
 * 过滤完只剩孤立节点、边全消失，看不出异常对象跟什么有关）。
 */
const visibleNodes = computed(() => {
  const ns = namespaceFilter.value;
  const st = statusFilter.value;
  const inScope = rawNodes.value.filter((n) => {
    // 集群级对象（namespace 为空）不受命名空间过滤影响 —— 原版同样只对
    // 命名空间级对象应用该过滤，否则选中全部命名空间会把 Node/Namespace/
    // CRD 这类对象整批藏掉。
    if (ns.length > 0 && n.namespace && !ns.includes(n.namespace)) return false;
    return true;
  });
  if (st.length === 0) return inScope;
  const seeds = new Set(
    inScope
      .filter((n) => st.includes(statusById.value.get(n.id) ?? 'success'))
      .map((n) => n.id),
  );
  return expandByContext(inScope, allEdges.value, seeds);
});

/** 当前视图的关系边（两端都在视图内）。 */
const visibleEdges = computed<GraphEdge[]>(() => {
  const ids = new Set(visibleNodes.value.map((n) => n.id));
  return allEdges.value.filter((e) => ids.has(e.source) && ids.has(e.target));
});

/** 按「分组方式」分组。 */
const groups = computed(() =>
  groupByMode(visibleNodes.value, visibleEdges.value, groupMode.value),
);

/**
 * 画布上被折叠的分组 id（对齐上游 collapsed 语义）。
 *
 * 上游 GraphCanvas-*.js 的 group 节点带 `collapsed` 标记，可见性遍历遇到折叠组
 * 不再下钻子节点：组框（标题 + 成员数）留着，成员既不画也不参与布局。复刻按同一
 * 语义做 —— 折叠只影响可见性，不改分组口径。
 */
const collapsedGroups = ref<string[]>([]);

/** 折叠集合（判存在用）。 */
const collapsedGroupSet = computed(() => new Set(collapsedGroups.value));

/** 是否有要出框的折叠组（决定「成员全不可见」时画布是否还有东西）。 */
const hasCollapsedBox = computed(() => {
  const set = collapsedGroupSet.value;
  return set.size > 0 && groups.value.some((g) => set.has(g.id));
});

/** 折叠组内的对象 id（不参与渲染，也不喂给布局）。 */
const collapsedLeafIds = computed(() => {
  const ids = new Set<string>();
  const set = collapsedGroupSet.value;
  if (set.size === 0) return ids;
  const visit = (n: GraphNode) => {
    if (n.nodes?.length) {
      for (const child of n.nodes) visit(child);
      return;
    }
    ids.add(n.id);
  };
  for (const g of groups.value) {
    if (set.has(g.id)) visit(g);
  }
  return ids;
});

/** 折叠后仍要画的对象。 */
const renderNodes = computed(() => {
  const hidden = collapsedLeafIds.value;
  if (hidden.size === 0) return visibleNodes.value;
  return visibleNodes.value.filter((n) => !hidden.has(n.id));
});

/** 折叠后仍要画的边（两端都还在视图内）。 */
const renderEdges = computed(() => {
  const ids = new Set(renderNodes.value.map((n) => n.id));
  return visibleEdges.value.filter(
    (e) => ids.has(e.source) && ids.has(e.target),
  );
});

/**
 * 折叠 / 展开一个分组容器（点组框标题条触发）。
 *
 * 只动 collapsedGroups，分组树不重建 —— 与上游一致：折叠是视图态，不是筛选。
 */
function toggleGroupCollapse(groupId: string) {
  const set = new Set(collapsedGroups.value);
  if (set.has(groupId)) set.delete(groupId);
  else set.add(groupId);
  collapsedGroups.value = [...set];
}

// 换分组方式后旧组 id 不再存在 ⇒ 折叠态整体作废（否则切回来会莫名折叠）。
watch(groupMode, () => {
  collapsedGroups.value = [];
});

// 折叠掉的组里若有当前选中对象，画布上已经没有它 ⇒ 清掉选中，
// 避免抽屉指向看不见的对象（URL 里的 selectedNodeId 随之清空）。
watch(collapsedLeafIds, (ids) => {
  const id = selectedId.value;
  if (id && ids.has(id)) selectedId.value = '';
});

/** 参与渲染的节点子集（大图保护；折叠掉的成员先剔除，不占渲染预算）。 */
const renderSet = computed(() =>
  selectRenderSubset(
    renderNodes.value,
    renderEdges.value,
    MAX_RENDER_NODES,
    selectedId.value,
  ),
);

/**
 * SVG 画布布局（异步写入）。
 *
 * 布局交给 ELK 的 layered 复合算法（分组容器包住成员，对齐上游），算完才回写；
 * 未完成时画布为空 + 轻量忙碌态，避免把半成品画上去抖动。
 */
const layout = ref<ElkLayoutResult>({
  edges: [],
  groups: [],
  height: 0,
  nodes: [],
  width: 0,
});

/** 是否正在算布局（画布忙碌态）。 */
const layoutPending = ref(false);

/**
 * 深链要求的选中对象。
 *
 * 必须声明在 runLayout 之前 —— 下面的 `watch(..., runLayout, { immediate: true })`
 * 在 setup 期就会执行一次，晚声明会踩 TDZ。
 */
const pendingSelectedNodeId = ref('');

/** 应用深链选中：布局里真有这个节点才选中，否则静默丢弃（不报错、不清图）。 */
function applyPendingSelection() {
  const id = pendingSelectedNodeId.value;
  if (!id) return;
  if (layout.value.nodes.some((n) => n.id === id)) {
    selectedId.value = id;
  }
  pendingSelectedNodeId.value = '';
}

/** 布局序号：只回写最后一次触发的结果（防过期覆盖）。 */
let layoutSeq = 0;

/** 重算画布布局：ELK 优先，失败回落手写分层。 */
async function runLayout() {
  const seq = ++layoutSeq;
  const nodeList = renderSet.value.nodes;
  const edgeList = renderSet.value.edges;
  // 全都折叠掉时节点为空，但折叠组仍要出框 —— 否则用户点不到任何东西展开回来。
  if (nodeList.length === 0 && !hasCollapsedBox.value) {
    layout.value = { edges: [], groups: [], height: 0, nodes: [], width: 0 };
    layoutPending.value = false;
    return;
  }
  layoutPending.value = true;
  try {
    const next = await layoutWithElk(nodeList, edgeList, groups.value, {
      aspectRatio: canvasAspect.value,
      collapsedGroups: collapsedGroups.value,
    });
    if (seq !== layoutSeq) return;
    layout.value = next;
    applyPendingSelection();
    autoFitIfNeeded();
  } catch (error) {
    if (seq !== layoutSeq) return;
    // ELK 不可用（worker 加载失败且主线程版也失败）⇒ 回落到手写分层布局，
    // 画布不会空着；分组容器此时没有坐标，只能留空。
    log.warn('ELK 布局不可用，回落到手写分层布局', error);
    layout.value = { ...layoutGraph(nodeList, edgeList), groups: [] };
    applyPendingSelection();
    autoFitIfNeeded();
  } finally {
    if (seq === layoutSeq) layoutPending.value = false;
  }
}

/**
 * 画布宽高比（原版 GraphCanvas 的 ResizeObserver → elk.aspectRatio）。
 *
 * 写死 1.5 时，宽屏（1920）下 ELK 仍按 3:2 排，画布右侧会空、fit 百分比偏低；
 * 跟随容器后布局变扁，同样的数据 fit 出来更大（实测 1920×1000 时 13% → 16%）。
 */
const canvasAspect = ref(1.5);

/** 画布区容器（用来把 body 限高到视口内，见 .rm-body 注释）。 */
const bodyRef = ref<HTMLElement | null>(null);

function syncBodyMaxHeight() {
  const el = bodyRef.value;
  if (!el) return;
  const top = el.getBoundingClientRect().top;
  const max = Math.max(240, window.innerHeight - top - 12);
  el.style.maxHeight = `${max}px`;
}
let aspectObserver: null | ResizeObserver = null;
let aspectTimer: null | ReturnType<typeof setTimeout> = null;

/** 观察画布尺寸，宽高比变化超过阈值才重排（防抖动）。 */
function observeCanvasAspect() {
  const el = svgRef.value;
  if (!el || typeof ResizeObserver === 'undefined') return;
  aspectObserver?.disconnect();
  aspectObserver = new ResizeObserver(() => {
    if (aspectTimer) clearTimeout(aspectTimer);
    aspectTimer = setTimeout(() => {
      const r = el.getBoundingClientRect();
      syncBodyMaxHeight();
      if (r.width < 40 || r.height < 40) return;
      const next = Math.round((r.width / r.height) * 100) / 100;
      if (Math.abs(next - canvasAspect.value) < 0.08) return;
      canvasAspect.value = next;
    }, 150);
  });
  aspectObserver.observe(el);
}

/**
 * 布局输入的内容签名。
 *
 * 不能直接 watch(renderSet)：它的引用会随「选中对象」一起变（selectRenderSubset
 * 的 focusId 就取自 selectedId），于是点一下节点就触发整图重排——实测第二次 ELK
 * 布局不返回，画布永久停在「加载中」。所以只让内容变化驱动重排，选中只影响高亮。
 */
const layoutSignature = computed(() => {
  let hash = 2_166_136_261;
  for (const n of renderSet.value.nodes) {
    for (let i = 0; i < n.id.length; i++) {
      hash ^= n.id.codePointAt(i) ?? 0;
      hash = Math.imul(hash, 16_777_619);
    }
  }
  const groupIds = groups.value
    .map((g) => `${g.id}/${g.nodes?.length ?? 0}`)
    .join(',');
  // 折叠态也进签名：折叠组的容器尺寸与成员集合都变了，必须重排。
  const collapsed = collapsedGroups.value.toSorted().join('|');
  // 宽高比也进签名：容器变形后 ELK 要按新比例重排（原版同款）。
  const aspect = Math.round(canvasAspect.value * 100);
  return `${renderSet.value.nodes.length}:${renderSet.value.edges.length}:${hash >>> 0}:${groupIds}:${collapsed}:${aspect}`;
});

/**
 * 串行调度布局：ELK 同一时刻只跑一次，避免并发调用卡死。
 *
 * 期间来的新请求排在上一次之后；runLayout 内部的 layoutSeq 会丢弃过期结果。
 */
let layoutQueue: Promise<void> = Promise.resolve();
function scheduleLayout() {
  layoutQueue = layoutQueue.then(runLayout, runLayout);
}

// 渲染集合的内容或分组树变化即重排；分组树与左侧树同源。
watch(layoutSignature, scheduleLayout, { immediate: true });

/** 被裁掉、未渲染的节点数。 */
const omittedCount = computed(() => renderSet.value.omitted);

/** 全部分组 id（「全部展开」用）。 */
const allGroupIds = computed(() => {
  const ids: string[] = [];
  const visit = (n: GraphNode) => {
    if (!n.nodes?.length) return;
    ids.push(n.id);
    for (const child of n.nodes) visit(child);
  };
  for (const g of groups.value) visit(g);
  return ids;
});

/** 当前生效的展开集合。 */
const expandedKeys = computed(() => {
  if (expandAll.value === true) return allGroupIds.value;
  if (expandAll.value === false) return [];
  return collectExpandedByDefault(groups.value);
});

/** 图规模（节点 + 关系），原版用它决定是否显示「全部展开」。 */
const graphSize = computed(
  () => visibleNodes.value.length + visibleEdges.value.length,
);

/**
 * 搜索结果命中集。
 *
 * 原版语义（ResourceMapView 的 searchChange）：不改变图的前提下，按 label
 * 或 kind 不区分大小写匹配，命中节点高亮、其余置灰。复刻此前把搜索词当过滤
 * 条件用，搜 Pod 这种 Kind 名会把整图清空（没有任何对象叫 Pod），与占位文案
 * 「搜索数据源」的意图也相悖。
 */
const searchHits = computed(() => {
  const kw = keywordDebounced.value.trim().toLowerCase();
  if (!kw) return [];
  return visibleNodes.value.filter(
    (n) =>
      (n.label || '').toLowerCase().includes(kw) ||
      (n.kind || '').toLowerCase().includes(kw),
  );
});

/** 命中节点的 id 集合（画布高亮 / 置灰用）。 */
const searchHitIds = computed(() => new Set(searchHits.value.map((n) => n.id)));

/** 组的健康状态 = 组内最严重的状态。 */
function groupStatus(n: GraphNode): ObjStatus {
  if (!n.nodes?.length) return statusById.value.get(n.id) ?? 'success';
  return worstStatus(n.nodes.map((c) => groupStatus(c)));
}

/** 分组节点 → 树行。 */
function toTreeRow(n: GraphNode): TreeRow {
  const isGroup = (n.nodes?.length ?? 0) > 0;
  const row: TreeRow = {
    chips: isGroup ? kindSummary(n) : [],
    count: countLeaves(n),
    id: n.id,
    isGroup,
    kindText: n.groupSubtitle ?? n.subtitle,
    label: n.label,
    namespace: n.namespace,
    nodeId: isGroup ? '' : n.id,
    status: isGroup
      ? groupStatus(n)
      : (statusById.value.get(n.id) ?? 'success'),
  };
  const children = (n.nodes ?? []).map((c) => toTreeRow(c));
  if (children.length > 0) row.children = children;
  return row;
}

/** 树数据。 */
const treeData = computed<TreeRow[]>(() =>
  groups.value.map((n) => toTreeRow(n)),
);

/** 选中对象的相关节点 id（用于画布高亮）。 */
const relatedIds = computed(() => {
  const set = new Set<string>();
  const id = selectedId.value;
  if (!id) return set;
  for (const e of visibleEdges.value) {
    if (e.source === id) set.add(e.target);
    if (e.target === id) set.add(e.source);
  }
  return set;
});

/** 选中对象。 */
const selectedNode = computed(
  () => visibleNodes.value.find((n) => n.id === selectedId.value) ?? null,
);

/** 选中对象 → 状态。 */
const selectedStatus = computed<ObjStatus>(() =>
  selectedId.value
    ? (statusById.value.get(selectedId.value) ?? 'success')
    : 'success',
);

/**
 * 六边形路径（平顶），用于节点卡左侧的 Kind 徽标。
 *
 * 原版节点卡左侧是「六边形 + Kind 线框图标」；本仓没有 K8s 图标集，
 * 这里画同形状的六边形 + Kind 首字母，保持同一套视觉语言而不是伪造图形。
 */
function hexPath(cx: number, cy: number, r: number): string {
  const points: Array<[number, number]> = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i;
    points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  return `${points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} Z`;
}

/** Kind 首字母（Deployment → D，ConfigMap → C，未知 → ?）。 */
function kindInitial(kind: string): string {
  const k = String(kind || '').trim();
  return k ? k.charAt(0).toUpperCase() : '?';
}

/** 相对时间（对齐原版：刚刚 / N 秒前 / N 分钟前 / N 小时前 / N 天前）。 */
function ageText(value: unknown): string {
  const ts = new Date(String(value ?? '')).getTime();
  if (!Number.isFinite(ts)) return '';
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 5) return '刚刚';
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  return `${Math.floor(hour / 24)} 天前`;
}

/** 元数据行。 */
const metaRows = computed(() => {
  const n = selectedNode.value;
  if (!n) return [];
  const meta = n.kubeObject?.metadata ?? {};
  const labels = Object.entries(meta?.labels ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const annotations = Object.entries(meta?.annotations ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  return [
    { label: '名称', value: n.label },
    { label: '类型', value: n.kind },
    { label: '命名空间', value: n.namespace || '（集群级）' },
    { label: 'UID', value: n.id },
    { label: '集群', value: n.clusterId || clusterId.value },
    { label: '创建时间', value: ageText(meta?.creationTimestamp) },
    { label: '标签', value: labels || '（无）' },
    { label: '注解', value: annotations || '（无）' },
  ];
});

/** 选中对象的下游（我指向的关系）。 */
const relatedOut = computed<RelationRow[]>(() => {
  const id = selectedId.value;
  if (!id) return [];
  const byId = new Map(visibleNodes.value.map((n) => [n.id, n]));
  return visibleEdges.value
    .filter((e) => e.source === id)
    .map((e) => {
      const other = byId.get(e.target);
      return {
        category: e.category,
        key: `out-${e.target}-${e.label}`,
        label: e.label,
        name: other?.label ?? e.target,
        otherId: e.target,
        sub: other?.subtitle ?? '',
      };
    });
});

/** 选中对象的上游（指向我的关系）。 */
const relatedIn = computed<RelationRow[]>(() => {
  const id = selectedId.value;
  if (!id) return [];
  const byId = new Map(visibleNodes.value.map((n) => [n.id, n]));
  return visibleEdges.value
    .filter((e) => e.target === id)
    .map((e) => {
      const other = byId.get(e.source);
      return {
        category: e.category,
        key: `in-${e.source}-${e.label}`,
        label: e.label,
        name: other?.label ?? e.source,
        otherId: e.source,
        sub: other?.subtitle ?? '',
      };
    });
});

/** 选中对象的 YAML。 */
const selectedYaml = computed(() =>
  selectedNode.value ? toYaml(selectedNode.value.kubeObject) : '',
);

/**
 * 状态 tab 的 Kind 专属信息。
 *
 * 口径对齐原版 \`components/status/*\`（16 个小组件）：每个 Kind 只挑几个能直接
 * 判断健康的读数，纯展示、零请求。具体字段在 \`statusDetails.ts\` 里实现并单测。
 */
const kindDetails = computed<Array<{ label: string; value: string }>>(() => {
  const n = selectedNode.value;
  if (!n) return [];
  return statusDetails(n.kind, n.kubeObject);
});

/** 该 Kind 是否有专属摘要（没有则显示 Generic 提示，对齐原版 GenericStatus）。 */
const hasKindDetails = computed(() => kindDetails.value.length > 0);

/* ------------------------------------------------------------------ */
/* 交互                                                                */
/* ------------------------------------------------------------------ */

/** 选中一个对象（打开详情抽屉）。 */
function selectNode(id: string) {
  selectedId.value = id;
  detailTab.value = 'meta';
  drawerVisible.value = true;
}

/** 树项点击。 */
function onTreeClick(data: TreeRow) {
  if (!data.nodeId) return;
  selectNode(data.nodeId);
  focusNode(data.nodeId);
}

/** 把画布视图对准某个节点（树 → 画布联动）。 */
function focusNode(id: string) {
  const target = layout.value.nodes.find((x) => x.id === id);
  const el = svgRef.value;
  if (!target || !el) return;
  const rect = el.getBoundingClientRect();
  const w = rect.width || 800;
  const h = rect.height || 600;
  pan.value = {
    x: w / 2 - (target.x + target.w / 2) * zoom.value,
    y: h / 2 - (target.y + target.h / 2) * zoom.value,
  };
}

/** 画布节点点击。 */
function onCanvasClick(node: GraphNode) {
  if (dragMoved) return;
  selectNode(node.id);
}

/* --- 节点右键菜单（对齐原版 NodeContextMenu） --- */

/** 右键菜单锚点与目标节点。 */
const ctxMenu = ref<{
  node: GraphNode | null;
  visible: boolean;
  x: number;
  y: number;
}>({ node: null, visible: false, x: 0, y: 0 });

/** 工作负载类 Kind：原版给它们额外的「重启」动作。 */
const WORKLOAD_KINDS = new Set(['DaemonSet', 'Deployment', 'StatefulSet']);

/**
 * 当前节点可用的菜单项（按 Kind 区分）。
 *
 * 对齐原版 NodeContextMenu 的菜单构造：ConfigMap / Secret = 查看详情·编辑 YAML·
 * 复制 YAML；Pod 追加 查看日志·进入终端·Debug Container；工作负载追加 重启与
 * 伸缩（原版对 DaemonSet 也给伸缩，1:1 保留）。
 */
const ctxMenuItems = computed(() => {
  const node = ctxMenu.value.node;
  if (!node) return [];
  const items = [
    { key: 'detail', label: '查看详情' },
    { key: 'edit', label: '编辑 YAML' },
    { key: 'copy', label: '复制 YAML' },
  ];
  if (node.kind === 'Pod') {
    items.push(
      { key: 'logs', label: '查看日志' },
      { key: 'exec', label: '进入终端' },
      { key: 'debug', label: 'Debug Container' },
    );
  }
  if (WORKLOAD_KINDS.has(node.kind)) {
    items.push({ key: 'restart', label: '重启' });
    if (canScale(node.kind)) items.push({ key: 'scale', label: '伸缩' });
  }
  items.push({ key: 'refresh', label: '刷新数据' });
  return items;
});

/** 在画布节点上右键（只定位菜单，不改变选中，免得点菜单时抽屉跟着跳）。 */
function openCtxMenu(ev: MouseEvent, node: GraphNode) {
  // 用**视口坐标**：菜单自己 fixed 定位并在内部做边界收敛（对齐原版
  // teleport 到 body + 越界时往回收的做法），这样贴边右键不会被裁掉。
  ctxMenu.value = { node, visible: true, x: ev.clientX, y: ev.clientY };
}

/** 关菜单。 */
function closeCtxMenu() {
  if (!ctxMenu.value.visible) return;
  ctxMenu.value = { ...ctxMenu.value, visible: false };
}

/**
 * 菜单开着时，页面上任意一次按下都先关菜单。
 *
 * ⚠️ 早期实现用一层 `inset: 0` 的透明遮罩「点外部关闭」，但它会**盖住画布的
 * 缩放 / 锁定控件**（实测 elementFromPoint 命中的是遮罩）⇒ 用户点「+」只会把
 * 菜单关掉、按钮不响应。改成 window 捕获阶段监听：只关闭菜单，不拦截事件，
 * 一份点击既关菜单又照常作用到下面的控件。
 */
function onDocPointerDown(ev: PointerEvent) {
  if (!ctxMenu.value.visible) return;
  const target = ev.target as HTMLElement | null;
  // 点菜单自身不关（菜单项的 click 要照常派发）。
  if (target?.closest('.rm-node-menu')) return;
  closeCtxMenu();
}

/** 对象定位（详情 / 编辑 / 日志 / 终端共用）。 */
function nodeLocation(node: GraphNode) {
  return {
    apiVersion: (node.kubeObject as any)?.apiVersion,
    clusterId: node.clusterId || clusterId.value,
    name: node.label,
    namespace: node.namespace,
    resource: node.sourceId,
  };
}

/** 对象详情页路径（推不出来 ⇒ null）。 */
function detailPathOf(node: GraphNode): null | string {
  return objectDetailPath(nodeLocation(node));
}

/** 编辑页路径：详情路径 + /edit（后端菜单注册的同一 pattern）。 */
function editPathOf(node: GraphNode): null | string {
  const d = detailPathOf(node);
  return d ? `${d}/edit` : null;
}

/** Pod 日志页路径。 */
function logPathOf(node: GraphNode): null | string {
  const cid = node.clusterId || clusterId.value;
  if (!cid || !node.namespace || !node.label) return null;
  return `/k8s/${encodeURIComponent(cid)}/api/v1/namespaces/${encodeURIComponent(node.namespace)}/pods/${encodeURIComponent(node.label)}/log`;
}

/** 复制对象 YAML。 */
async function copyNodeYaml(node: GraphNode) {
  try {
    await navigator.clipboard.writeText(toYaml(node.kubeObject ?? {}));
    ElMessage.success('YAML 已复制到剪贴板');
  } catch {
    ElMessage.error('复制失败，请手动选择文本');
  }
}

/** 重启对话框目标（null = 关闭）。 */
const restartTarget = ref<GraphNode | null>(null);

/** 重启对话框显隐（v-model；关掉时清空目标）。 */
const restartVisible = computed({
  get: () => restartTarget.value !== null,
  set: (v: boolean) => {
    if (!v) restartTarget.value = null;
  },
});

/** 伸缩对话框目标。 */
const scaleTarget = ref<GraphNode | null>(null);

/** 伸缩对话框显隐。 */
const scaleVisible = computed({
  get: () => scaleTarget.value !== null,
  set: (v: boolean) => {
    if (!v) scaleTarget.value = null;
  },
});

/** 调试容器对话框目标（仅 Pod）。 */
const debugTarget = ref<GraphNode | null>(null);

/** 调试容器对话框显隐。 */
const debugVisible = computed({
  get: () => debugTarget.value !== null,
  set: (v: boolean) => {
    if (!v) debugTarget.value = null;
  },
});

/** 菜单项派发。 */
async function onCtxMenuSelect(key: string) {
  const node = ctxMenu.value.node;
  closeCtxMenu();
  if (!node) return;
  if (key === 'detail') {
    const p = detailPathOf(node);
    if (p) router.push(p);
    else ElMessage.warning('该资源没有详情页');
    return;
  }
  if (key === 'edit') {
    const p = editPathOf(node);
    if (p) router.push(p);
    else ElMessage.warning('该资源没有编辑页');
    return;
  }
  if (key === 'copy') {
    await copyNodeYaml(node);
    return;
  }
  if (key === 'logs') {
    const p = logPathOf(node);
    if (p) router.push(p);
    else ElMessage.warning('该资源不支持查看日志');
    return;
  }
  if (key === 'exec') {
    const cid = node.clusterId || clusterId.value;
    if (cid && node.namespace) {
      router.push(
        podExecPath({
          clusterId: cid,
          namespace: node.namespace,
          podName: node.label,
        }),
      );
    } else {
      ElMessage.warning('该资源不支持进入终端');
    }
    return;
  }
  if (key === 'restart') {
    restartTarget.value = node;
    return;
  }
  if (key === 'scale') {
    scaleTarget.value = node;
    return;
  }
  if (key === 'debug') {
    debugTarget.value = node;
    return;
  }
  if (key === 'refresh') {
    load();
  }
}

/** 边是否与选中对象相关。 */
function isEdgeActive(e: GraphEdge): boolean {
  if (!selectedId.value) return false;
  return e.source === selectedId.value || e.target === selectedId.value;
}

/** 是否显示该边的标签（关系数多时只显示与选中对象相关的）。 */
function shouldShowLabel(e: GraphEdge): boolean {
  if (visibleEdges.value.length <= EDGE_LABEL_LIMIT) return true;
  return isEdgeActive(e);
}

/** 节点是否淡化（选中后，与选中对象无关的节点淡化）。 */
function isNodeDim(id: string): boolean {
  // 有搜索命中时非命中节点置灰（原版语义：高亮命中、其余淡化）。
  if (searchHitIds.value.size > 0) return !searchHitIds.value.has(id);
  if (!selectedId.value) return false;
  if (id === selectedId.value) return false;
  return !relatedIds.value.has(id);
}

/** 节点状态（画布着色 / 图例）。 */
function nodeStatus(id: string): ObjStatus {
  return statusById.value.get(id) ?? 'success';
}

/* --- 画布缩放 / 平移 --- */

const svgRef = ref<null | SVGSVGElement>(null);

const zoom = ref(0.8);
const pan = ref({ x: 0, y: 0 });
/** 视图是否已被用户动过（动过就不再自动「适应屏幕」，避免抢走用户视角）。 */
const viewTouched = ref(false);

/** 自动适配被可读下限夹住（提示「已按 N% 显示，可缩放/平移」）。 */
const autoFitClamped = ref(false);
/** 是否已经做过首帧自动「适应屏幕」（只做一次）。 */
let autoFitDone = false;
/** 画布变换。 */
const canvasTransform = computed(
  () => `translate(${pan.value.x},${pan.value.y}) scale(${zoom.value})`,
);

/**
 * 适应屏幕：按内容包围盒缩放并居中。
 *
 * 包围盒优先用 ELK 根图宽高（含分组 padding，比节点极值更贴真实内容）；
 * 手写回落布局没有根图宽高时，才退回节点/分组极值。
 */
function fitMetrics(minZoom: number = MIN_ZOOM): null | {
  fit: number;
  panX: number;
  panY: number;
  zoom: number;
} {
  const nodes = layout.value.nodes;
  const el = svgRef.value;
  if (!el) return null;
  // 只剩折叠组框时也要能适应屏幕（否则框会留在视野外）。
  if (nodes.length === 0 && layout.value.groups.length === 0) return null;
  const rect = el.getBoundingClientRect();
  const w = rect.width || 800;
  const h = rect.height || 600;
  // 分组容器比节点外扩一圈（padding），一并算进包围盒，否则组框会被裁掉。
  const boxes = [
    ...nodes.map((n) => ({ h: n.h, w: n.w, x: n.x, y: n.y })),
    ...layout.value.groups.map((g) => ({ h: g.h, w: g.w, x: g.x, y: g.y })),
  ];
  const maxX = Math.max(...boxes.map((b) => b.x + b.w), 1);
  const maxY = Math.max(...boxes.map((b) => b.y + b.h), 1);
  const contentW = layout.value.width > 0 ? layout.value.width : maxX;
  const contentH = layout.value.height > 0 ? layout.value.height : maxY;
  // 原版 fitView 的 padding 是比例（0.2 ⇒ 内容占 60% 视口），这里同口径。
  const availW = Math.max(1, w * (1 - 2 * FIT_PADDING_RATIO));
  const availH = Math.max(1, h * (1 - 2 * FIT_PADDING_RATIO));
  const fit = Math.min(availW / contentW, availH / contentH);
  const next = Math.min(2, Math.max(minZoom, fit));
  const scaledW = contentW * next;
  const scaledH = contentH * next;
  return {
    fit,
    panX: scaledW <= w ? (w - scaledW) / 2 : 24,
    panY: scaledH <= h ? (h - scaledH) / 2 : 24,
    zoom: next,
  };
}

/** 应用「适应屏幕」；返回 fit 是否被可读下限夹住。 */
function fitToScreen(minZoom: number = MIN_ZOOM): boolean {
  const m = fitMetrics(minZoom);
  if (!m) return false;
  zoom.value = m.zoom;
  pan.value = { x: m.panX, y: m.panY };
  return m.fit < minZoom - 1e-9;
}

/** 工具条「适应屏幕」按钮（用户主动操作 ⇒ 记忆为 fit，之后不再自动适应）。 */
function onFitToScreenClick() {
  viewTouched.value = true;
  persistViewportMode('fit');
  autoFitClamped.value = false;
  fitToScreen();
}

/**
 * 首帧布局完成后自动「适应屏幕」。
 *
 * 只在用户还没动过视图、且还没自动适应过时执行一次；之后改筛选（数据源 /
 * 命名空间 / 关系类别）导致的重排保持用户当前视角，不强制重置。
 * 走 nextTick 等画布拿到最终尺寸再算，不引入定时器。
 */
function autoFitIfNeeded() {
  if (viewLocked.value || autoFitDone || viewTouched.value) return;
  if (layout.value.nodes.length === 0 && layout.value.groups.length === 0) {
    return;
  }
  autoFitDone = true;
  void nextTick(() => {
    // 1) 用户上次选了 100% ⇒ 一直用 100%（原版同款记忆）。
    if (viewportMode.value === '100%') {
      zoom.value = 1;
      pan.value = { x: 24, y: 24 };
      autoFitClamped.value = false;
      return;
    }
    // 2) fit 太小就不要硬塞：首屏 100% + 提示（KuBuddy 口径，原版没有）。
    const m = fitMetrics(MIN_ZOOM);
    if (!m) return;
    if (m.fit < AUTO_FIT_READABLE_ZOOM) {
      zoom.value = 1;
      pan.value = { x: 24, y: 24 };
      autoFitClamped.value = true;
      return;
    }
    zoom.value = m.zoom;
    pan.value = { x: m.panX, y: m.panY };
    autoFitClamped.value = false;
  });
}

/** 缩放至 100%（内容左上角对齐；记忆为 100%，原版同键名同语义）。 */
function zoom100() {
  viewTouched.value = true;
  persistViewportMode('100%');
  autoFitClamped.value = false;
  zoom.value = 1;
  pan.value = { x: 24, y: 24 };
}

/** 缩放上限（原版画布同为 3 倍；滚轮与按钮共用）。 */
const MAX_ZOOM = 3;

/**
 * 画布「锁定视角」（原版左下角的锁图标）。
 *
 * 锁定后：滚轮缩放、拖拽平移、首帧/重排后的自动「适应屏幕」都不生效 ——
 * 用来在排查时钉住当前视角，避免刷新数据把视野带走。
 */
const viewLocked = ref(false);

/** 切换锁定（切入锁定时顺手标记视图已被动过，免得后续自动适应抢视角）。 */
function toggleViewLock() {
  viewLocked.value = !viewLocked.value;
  if (viewLocked.value) viewTouched.value = true;
}

/** 以画布中心为锚按倍数缩放（原版左下角的 ± 图标）。 */
function zoomBy(factor: number) {
  const el = svgRef.value;
  if (!el) return;
  viewTouched.value = true;
  const rect = el.getBoundingClientRect();
  const cx = (rect.width || 800) / 2;
  const cy = (rect.height || 600) / 2;
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom.value * factor));
  const k = next / zoom.value;
  pan.value = {
    x: cx - (cx - pan.value.x) * k,
    y: cy - (cy - pan.value.y) * k,
  };
  zoom.value = next;
}

/** 居中到搜索结果。 */
function centerOnResults() {
  viewTouched.value = true;
  const hit = searchHits.value[0];
  if (hit) focusNode(hit.id);
}

/** 切换「全部展开 / 全部折叠」。 */
function toggleExpandAll() {
  expandAll.value = expandAll.value !== true;
  treeKey.value += 1;
}

/** 滚轮缩放。 */
function onWheel(ev: WheelEvent) {
  if (viewLocked.value) return;
  const el = svgRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const mx = ev.clientX - rect.left;
  const my = ev.clientY - rect.top;
  viewTouched.value = true;
  const next = Math.min(
    3,
    Math.max(MIN_ZOOM, zoom.value * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)),
  );
  const k = next / zoom.value;
  pan.value = {
    x: mx - (mx - pan.value.x) * k,
    y: my - (my - pan.value.y) * k,
  };
  zoom.value = next;
}

let dragStart: null | { x: number; y: number } = null;
let dragMoved = false;

function onPointerDown(ev: PointerEvent) {
  // 锁定视角时不许拖拽平移（否则「锁定」只锁缩放，等于没锁）。
  if (viewLocked.value) return;
  viewTouched.value = true;
  dragStart = { x: ev.clientX, y: ev.clientY };
  dragMoved = false;
}

function onPointerMove(ev: PointerEvent) {
  if (!dragStart) return;
  const dx = ev.clientX - dragStart.x;
  const dy = ev.clientY - dragStart.y;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
  if (!dragMoved) return;
  pan.value = { x: pan.value.x + dx, y: pan.value.y + dy };
  dragStart = { x: ev.clientX, y: ev.clientY };
}

function onPointerUp() {
  dragStart = null;
}

/* --- 数据源 / 关系类别弹层 --- */

/** 数据源弹层里按关键字过滤后的分组（空组按情况隐藏）。 */
const filteredSourceGroups = computed(() => {
  const kw = sourceKeyword.value.trim().toLowerCase();
  return sourceGroups.value
    .map((g) =>
      kw
        ? {
            ...g,
            sources: g.sources.filter((s) =>
              `${s.label} ${s.resource}`.toLowerCase().includes(kw),
            ),
          }
        : g,
    )
    .filter((g) =>
      // 原版弹层常驻「自定义资源」组（集群没有 CRD 时组内为空）；
      // 搜索时则只留下有命中的组。
      kw
        ? g.sources.length > 0
        : g.sources.length > 0 || g.id === 'customresource',
    );
});

/** 全选可用（原版「选择已启用」：默认勾选的那批源）。 */
function selectUsableSources() {
  selectedSources.value = defaultSourceIds();
}

/** 组内数据源是否全被勾选（原版分组标题就是个「全选整组」的复选框）。 */
function groupAllChecked(g: DataSourceGroup): boolean {
  return (
    g.sources.length > 0 &&
    g.sources.every((s) => selectedSources.value.includes(s.resource))
  );
}

/** 点分组标题：整组勾选 / 整组取消（原版同）。 */
function toggleGroup(g: DataSourceGroup, checked: unknown) {
  const set = new Set(selectedSources.value);
  for (const s of g.sources) {
    if (checked) set.add(s.resource);
    else set.delete(s.resource);
  }
  selectedSources.value = [...set];
}

/** 全选数据源（含 CRD 动态项）。 */
function selectAllSources() {
  selectedSources.value = allSources.value.map((s) => s.resource);
}

/** 取消全选。 */
function clearSources() {
  selectedSources.value = [];
}

/** 全选关系类别。 */
function selectAllCategories() {
  enabledCategories.value = RELATION_CATEGORIES.map((c) => c.id);
}

/** 全不选关系类别。 */
function clearCategories() {
  enabledCategories.value = [];
}

/* --- 最近事件 --- */

/** 拉取选中对象的最近事件（集群缓存里的 events，按 involvedObject.uid 过滤）。 */
async function loadEvents(id: string) {
  events.value = [];
  if (!id) return;
  eventsLoading.value = true;
  try {
    const res: any = await listClusterCache({
      aliveType: 'alive',
      apiGroup: '',
      clusterId: clusterId.value,
      namespaced: 'true',
      pageNum: 1,
      pageSize: 200,
      resource: 'events',
    });
    events.value = unwrapList(res)
      .filter((e: any) => {
        const involved = e?.data?.involvedObject ?? e?.data?.regarding ?? {};
        return involved?.uid === id;
      })
      .toSorted((a: any, b: any) => {
        const ta = new Date(
          a?.data?.lastTimestamp ?? a?.data?.metadata?.creationTimestamp ?? 0,
        ).getTime();
        const tb = new Date(
          b?.data?.lastTimestamp ?? b?.data?.metadata?.creationTimestamp ?? 0,
        ).getTime();
        return tb - ta;
      })
      .slice(0, EVENT_LIMIT);
  } catch {
    events.value = [];
  } finally {
    eventsLoading.value = false;
  }
}

/** 画布缩略图（按内容包围盒等比缩放）。 */
/** 小地图视口（150×100，四周各留 5px）。 */
const MINI_W = 150;
const MINI_H = 100;
const MINI_PAD = 5;

/** 小地图是否显示（原版同款持久化键 kuboard-resource-map-minimap）。 */
const minimapVisible = ref(true);
try {
  minimapVisible.value = localStorage.getItem(MINIMAP_VISIBLE_KEY) !== '0';
} catch {
  // 隐私模式：保持默认显示
}

function toggleMinimap() {
  minimapVisible.value = !minimapVisible.value;
  try {
    localStorage.setItem(MINIMAP_VISIBLE_KEY, minimapVisible.value ? '1' : '0');
  } catch {
    // 同上
  }
}

/** 内容 → 小地图的缩放与偏移（点选/拖拽换算共用）。 */
const minimapGeometry = computed(() => {
  const nodes = layout.value.nodes;
  if (nodes.length === 0) return { maxX: 1, maxY: 1, scale: 0 };
  const maxX = Math.max(...nodes.map((n) => n.x + n.w), 1);
  const maxY = Math.max(...nodes.map((n) => n.y + n.h), 1);
  return {
    maxX,
    maxY,
    scale: Math.min(
      (MINI_W - MINI_PAD * 2) / maxX,
      (MINI_H - MINI_PAD * 2) / maxY,
    ),
  };
});

const minimap = computed(() => {
  const nodes = layout.value.nodes;
  const out: Array<{
    h: number;
    id: string;
    st: ObjStatus;
    w: number;
    x: number;
    y: number;
  }> = [];
  if (nodes.length === 0) return out;
  const { scale } = minimapGeometry.value;
  if (!scale) return out;
  const step = Math.max(1, Math.ceil(nodes.length / 400));
  for (let i = 0; i < nodes.length; i += step) {
    const n = nodes[i];
    if (!n) continue;
    out.push({
      h: Math.max(1, n.h * scale),
      id: n.id,
      st: nodeStatus(n.id),
      w: Math.max(1, n.w * scale),
      x: MINI_PAD + n.x * scale,
      y: MINI_PAD + n.y * scale,
    });
  }
  return out;
});

/** 当前视口在小地图上的位置（原版 MiniMap 的 viewport mask）。 */
const minimapViewport = computed(() => {
  const el = svgRef.value;
  const { scale } = minimapGeometry.value;
  if (!el || !scale) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1 || zoom.value <= 0) return null;
  return {
    h: (rect.height / zoom.value) * scale,
    w: (rect.width / zoom.value) * scale,
    x: MINI_PAD + (-pan.value.x / zoom.value) * scale,
    y: MINI_PAD + (-pan.value.y / zoom.value) * scale,
  };
});

const miniRef = ref<null | SVGSVGElement>(null);

/** 小地图指针 → 内容坐标。 */
function minimapPoint(ev: PointerEvent) {
  const el = miniRef.value;
  const { scale } = minimapGeometry.value;
  if (!el || !scale) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1) return null;
  const mx = ((ev.clientX - rect.left) / rect.width) * MINI_W;
  const my = ((ev.clientY - rect.top) / rect.height) * MINI_H;
  return { x: (mx - MINI_PAD) / scale, y: (my - MINI_PAD) / scale };
}

/** 把内容坐标点挪到画布中心（小地图点击/拖拽同款，原版 MiniMap 行为）。 */
function centerOnContentPoint(pt: { x: number; y: number }) {
  const el = svgRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  pan.value = {
    x: rect.width / 2 - pt.x * zoom.value,
    y: rect.height / 2 - pt.y * zoom.value,
  };
}

let miniDragging = false;

function onMinimapPointerDown(ev: PointerEvent) {
  if (viewLocked.value) return;
  ev.preventDefault();
  viewTouched.value = true;
  miniDragging = true;
  const pt = minimapPoint(ev);
  if (pt) centerOnContentPoint(pt);
  (ev.target as Element).setPointerCapture?.(ev.pointerId);
}

function onMinimapPointerMove(ev: PointerEvent) {
  if (!miniDragging || viewLocked.value) return;
  viewTouched.value = true;
  const pt = minimapPoint(ev);
  if (pt) centerOnContentPoint(pt);
}

function onMinimapPointerUp() {
  miniDragging = false;
}

/* ------------------------------------------------------------------ */
/* 深链（URL 参数，对齐原版可分享链接）                                */
/* ------------------------------------------------------------------ */

/**
 * URL 深链参数。
 *
 * 原版把 clusterId / namespaces / sources / groupBy / selectedNodeId 写进 query
 * 供分享；复刻端先在拿到集群与命名空间列表后校验、再应用，避免脏值把整图
 * 过滤成空白。
 */
interface DeepLink {
  /** 集群 uid（须在可选集群列表里）。 */
  clusterId?: string;
  /** 分组方式。 */
  group?: GroupMode;
  /** 命名空间（须在当前集群可见命名空间里）。 */
  namespaces?: string[];
  /** 关系类别 id（须是 RELATION_CATEGORIES 里的）。 */
  relCats?: string[];
  /** 数据源 resource id（须是 DATA_SOURCE_GROUPS 里的）。 */
  sources?: string[];
  /** 选中的对象 id（原版 URL 键名 `node`）；布局就位后若节点存在才应用。 */
  selectedNodeId?: string;
  /** 状态筛选（原版 URL 键名 `status`，逗号分隔 error/warning/success）。 */
  status?: ObjStatus[];
}

/** query 值 → 去空、去重的字符串数组（兼容 ?a=1,2 与 ?a=1&a=2）。 */
function queryList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value.map(String).join(',') : value;
  const text = typeof raw === 'string' ? raw : '';
  return [
    ...new Set(
      text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

/** 解析一次 query（只取值与去空，不做存在性校验）。 */
function parseDeepLink(): DeepLink {
  const q = route.query;
  const link: DeepLink = {};
  if (typeof q.clusterId === 'string' && q.clusterId) {
    link.clusterId = q.clusterId;
  }
  const namespaces = queryList(q.namespaces);
  if (namespaces.length > 0) link.namespaces = namespaces;
  const sources = queryList(q.sources);
  if (sources.length > 0) link.sources = sources;
  const relCats = queryList(q.relCats);
  if (relCats.length > 0) link.relCats = relCats;
  const status = queryList(q.status).filter((s): s is ObjStatus =>
    OBJ_STATUSES.has(s as ObjStatus),
  );
  if (status.length > 0) link.status = status;
  // 分组方式是枚举，非法值直接忽略（保持默认「按命名空间」）。
  // ⚠️ 原版参数名是 **group**（index-BaWU9BgG.js：`r.group = s.value.group`，
  // 且仅当 `group !== 'namespace'` 才写）；本端早期链接误写过 groupBy，读侧
  // 仍兼容，写侧只写 group。
  const groupRaw = q.group ?? q.groupBy;
  if (
    groupRaw === 'namespace' ||
    groupRaw === 'instance' ||
    groupRaw === 'node'
  ) {
    link.group = groupRaw;
  }
  // 选中对象：原版键名是 node（`r.node = s.value.selectedNodeId`）；
  // 本端早期链接误写过 selectedNodeId，读侧兼容。
  const selectedRaw = q.node ?? q.selectedNodeId;
  if (typeof selectedRaw === 'string' && selectedRaw) {
    link.selectedNodeId = selectedRaw;
  }
  return link;
}

/** 待应用的深链（集群 / 命名空间列表到位后校验并清空，只应用一次）。 */
const pendingDeepLink = ref<DeepLink | null>(null);
/** 深链是否已处理完（没处理完不回写 URL，避免把原始参数冲掉）。 */
const deepLinkReady = ref(false);

/**
 * 应用深链里的筛选条件（在命名空间与数据源表就位后调用）。
 *
 * 校验口径：命名空间必须在当前集群可见集合里、数据源必须是 allSources 里的
 * resource、关系类别必须是 RELATION_CATEGORIES 里的 id；过滤后为空则不动
 * 当前默认值（而不是把图过滤成空白）。
 */
function applyDeepLink() {
  const link = pendingDeepLink.value ?? {};
  pendingDeepLink.value = null;
  if (link.group) groupMode.value = link.group;
  if (link.status) statusFilter.value = link.status;
  if (link.namespaces) {
    const visible = new Set(namespaces.value);
    const hit = link.namespaces.filter((ns) => visible.has(ns));
    if (hit.length > 0) namespaceFilter.value = hit;
  }
  if (link.sources) {
    const avail = new Set(allSources.value.map((s) => s.resource));
    const hit = link.sources.filter((id) => avail.has(id));
    if (hit.length > 0) selectedSources.value = hit;
  }
  if (link.relCats) {
    const avail = new Set(RELATION_CATEGORIES.map((c) => c.id));
    const hit = link.relCats.filter((id) => avail.has(id));
    if (hit.length > 0) enabledCategories.value = hit;
  }
  // 选中对象要等布局算出节点坐标后才谈得上「存在」，先挂起。
  if (link.selectedNodeId) pendingSelectedNodeId.value = link.selectedNodeId;
  deepLinkReady.value = true;
}

/**
 * 当前筛选条件对应的 query。
 *
 * 键名与「何时写」都照原版（index-BaWU9BgG.js 的 `l()`）：
 *   clusterId / namespaces / sources / group（非默认分组才写）/ node（选中对象）/
 *   status（状态筛选）/ relCats —— 空值一律不写。
 */
const linkQuery = computed<Record<string, string>>(() => {
  const query: Record<string, string> = {};
  if (clusterId.value) query.clusterId = clusterId.value;
  if (namespaceFilter.value.length > 0) {
    query.namespaces = namespaceFilter.value.join(',');
  }
  query.sources = selectedSources.value.join(',');
  query.relCats = enabledCategories.value.join(',');
  // 默认分组（按命名空间）**不写进 URL**：原版实测默认态 URL 只有
  // clusterId / namespaces / sources / relCats 四个键（差异 F 的实测口径）。
  // 非默认分组才写，否则深链还原不出用户选过的分组。
  if (groupMode.value !== 'namespace') query.group = groupMode.value;
  if (selectedId.value) query.node = selectedId.value;
  if (statusFilter.value.length > 0) {
    query.status = statusFilter.value.join(',');
  }
  return query;
});

/** 序列化后的 query（去抖比较用，避免每点一下就写一次地址栏）。 */
const linkSignature = computed(() => JSON.stringify(linkQuery.value));
const linkSignatureDebounced = refDebounced(linkSignature, 400);

// 筛选条件变化 → 回写 URL（replace 不新增历史记录），保持链接可分享。
watch(linkSignatureDebounced, () => {
  if (!deepLinkReady.value) return;
  // 只改地址栏，不走 router：vben 按 fullPath 缓存视图，router.replace 会让
  // 整个资源图页面重建（实测：点一下节点就触发 onMounted → 全量重新取数 →
  // 画布空白约 5 秒且选中丢失）。这条链接只用于分享/回填，不需要路由响应。
  const href = router.resolve({ query: linkQuery.value }).fullPath;
  window.history.replaceState(window.history.state, '', href);
});

watch(clusterId, async (cid) => {
  namespaceFilter.value = [];
  await loadNamespaces(cid);
  // 能力探测要先于源表渲染：没装 Gateway API 的集群不该看到那个空组。
  await loadCapabilities(cid);
  // 「自定义资源」组要靠当前集群的 CRD 生成 ⇒ 先把源表补齐再取数。
  await loadCRDSources(cid);
  // 深链的命名空间 / 数据源要用上面两份列表校验，校验完才真正取数。
  const sourcesBefore = selectedSources.value;
  applyDeepLink();
  // 深链没带 namespaces（或带的值全不可见）⇒ 默认**全选**该集群命名空间。
  //
  // 原版口径实测（30895）：选中集群后 Toolbar 会把命名空间全部勾上，URL 里
  // 因此恒有 namespaces=<全量>。复刻此前留空 ⇒ 深链少一个键、分享链接还原
  // 度不同（RESOURCEMAP-2026-12-07 §9）。留空在筛选语义上等价于「不过滤」，
  // 所以这里改成显式全选，只影响 URL 与勾选态，不改变图的内容。
  if (cid && namespaceFilter.value.length === 0) {
    namespaceFilter.value = [...namespaces.value];
  }
  // 数据源弹层的计数 / 未缓存角标（失败降级，不影响取数）。
  await loadSourceMeta(cid);
  // 深链改了数据源时由 watch(selectedSources) 触发取数，避免重复请求。
  if (selectedSources.value === sourcesBefore) load();
});

watch(selectedSources, () => {
  load();
});

/**
 * 数据源弹层打开时才探「未缓存」（对齐原版按需拉取；见 probeUncached 注释）。
 * 已探过的 Kind 命中 cacheProbeCache，重复开合不会再发请求。
 */
watch(sourcePickerVisible, (visible) => {
  if (visible) void probeUncached(clusterId.value);
});

watch(selectedId, (id) => {
  loadEvents(id);
});

watch(
  () => [groups.value, groupMode.value],
  () => {
    if (expandAll.value === null) treeKey.value += 1;
  },
);

onMounted(async () => {
  window.addEventListener('pointerdown', onDocPointerDown, true);
  observeCanvasAspect();
  syncBodyMaxHeight();
  window.addEventListener('resize', syncBodyMaxHeight);
  pendingDeepLink.value = parseDeepLink();
  const wanted = pendingDeepLink.value.clusterId;
  await loadClusters();
  // clusterId 只接受集群列表里存在的值（否则选中不存在的集群 ⇒ 整图空白）；
  // 单个集群时沿用 loadClusters 的自动选中。
  if (wanted && clusters.value.some((c) => c.uid === wanted)) {
    // 触发下面的 watch：loadNamespaces → 校验深链 → 取数。
    clusterId.value = wanted;
  }
  // 没有任何可用集群 ⇒ 深链无从应用，允许回写（写回空 query）。
  if (!clusterId.value) {
    pendingDeepLink.value = null;
    deepLinkReady.value = true;
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onDocPointerDown, true);
  aspectObserver?.disconnect();
  window.removeEventListener('resize', syncBodyMaxHeight);
  if (aspectTimer) clearTimeout(aspectTimer);
});
</script>

<template>
  <div class="resource-map">
    <!-- 取数状态横幅（对齐原版 toolbar-banners）：未缓存=warning，无权限/失败=error -->
    <el-popover
      v-if="bannerVisible"
      :content="bannerDetail"
      placement="bottom-start"
      :width="420"
    >
      <template #reference>
        <el-alert
          class="rm-banner"
          :closable="false"
          :title="bannerSummary"
          :type="
            permissionErrors.length > 0 || otherErrors.length > 0 || !!errorMsg
              ? 'error'
              : 'warning'
          "
          show-icon
        />
      </template>
    </el-popover>

    <!-- 工具条（顺序对齐原版：数据源 / 集群 / 命名空间 / 分组方式 / 状态 / 关系类别 / 搜索 / 刷新） -->
    <div class="rm-toolbar">
      <el-popover
        v-model:visible="sourcePickerVisible"
        placement="bottom-start"
        :width="320"
        trigger="click"
      >
        <template #reference>
          <el-button class="toolbar-select">
            数据源
            <el-tag class="count-tag" effect="plain" size="small" type="info">
              {{ selectedSources.length }}
            </el-tag>
          </el-button>
        </template>
        <div class="source-picker">
          <el-input
            v-model="sourceKeyword"
            clearable
            placeholder="搜索数据源"
            size="small"
          />
          <div class="picker-actions">
            <el-button size="small" @click="selectUsableSources">
              全选可用
            </el-button>
            <el-button size="small" @click="selectAllSources">全选</el-button>
            <el-button size="small" @click="clearSources">取消全选</el-button>
          </div>
          <div class="picker-list">
            <div
              v-for="g in filteredSourceGroups"
              :key="g.id"
              class="picker-group"
            >
              <el-checkbox
                :indeterminate="groupIndeterminate(g)"
                :model-value="groupAllChecked(g)"
                class="picker-group-title"
                @change="(v: any) => toggleGroup(g, v)"
              >
                {{ g.label }}
                <el-tag
                  v-if="
                    g.sources.length > 0 &&
                    g.sources.every((s) => metaOf(s).cached === false)
                  "
                  class="source-uncached"
                  effect="plain"
                  size="small"
                  type="info"
                >
                  未缓存
                </el-tag>
              </el-checkbox>
              <el-checkbox-group v-model="selectedSources">
                <el-checkbox
                  v-for="s in g.sources"
                  :key="`${g.id}:${s.resource}`"
                  :disabled="isSourceForbidden(s)"
                  :label="s.resource"
                  :title="
                    isSourceForbidden(s)
                      ? `无权限访问 ${s.resource}`
                      : undefined
                  "
                >
                  <span class="source-item">
                    <span class="source-item-label">{{ s.label }}</span>
                    <el-tag
                      v-if="metaOf(s).count !== undefined"
                      class="source-count"
                      effect="plain"
                      size="small"
                      type="info"
                    >
                      {{ metaOf(s).count }}
                    </el-tag>
                    <el-tag
                      v-if="metaOf(s).cached === false"
                      class="source-uncached"
                      effect="plain"
                      size="small"
                      type="info"
                    >
                      未缓存
                    </el-tag>
                  </span>
                </el-checkbox>
              </el-checkbox-group>
            </div>
          </div>
        </div>
      </el-popover>

      <el-select v-model="clusterId" class="rm-cluster" placeholder="选择集群">
        <el-option
          v-for="c in clusters"
          :key="c.uid"
          :label="c.name"
          :value="c.uid"
        />
      </el-select>

      <el-select
        v-model="namespaceFilter"
        class="rm-namespaces"
        collapse-tags
        collapse-tags-tooltip
        multiple
        placeholder="命名空间"
      >
        <el-option v-for="ns in namespaces" :key="ns" :label="ns" :value="ns" />
      </el-select>

      <el-select v-model="groupMode" class="rm-group" placeholder="分组方式">
        <el-option label="命名空间" value="namespace" />
        <el-option label="实例" value="instance" />
        <el-option label="节点" value="node" />
      </el-select>

      <el-select
        v-model="statusFilter"
        class="rm-status"
        clearable
        multiple
        placeholder="状态"
      >
        <el-option label="正常" value="success" />
        <el-option label="警告" value="warning" />
        <el-option label="错误" value="error" />
      </el-select>

      <el-popover placement="bottom-start" :width="300" trigger="click">
        <template #reference>
          <el-button class="toolbar-select">
            关系类别
            <el-tag class="count-tag" effect="plain" size="small" type="info">
              {{ enabledCategories.length }}/{{ RELATION_CATEGORIES.length }}
            </el-tag>
          </el-button>
        </template>
        <div class="relation-picker">
          <div class="picker-actions">
            <el-button link size="small" @click="selectAllCategories">
              全选
            </el-button>
            <el-button link size="small" @click="clearCategories">
              全不选
            </el-button>
          </div>
          <el-checkbox-group v-model="enabledCategories" class="picker-list">
            <el-checkbox
              v-for="c in RELATION_CATEGORIES"
              :key="c.id"
              :label="c.id"
            >
              {{ c.label }}
            </el-checkbox>
          </el-checkbox-group>
        </div>
      </el-popover>

      <el-input
        v-model="keyword"
        class="rm-keyword"
        clearable
        placeholder="搜索数据源"
      />

      <el-button
        v-if="graphSize > 0 && graphSize < 50"
        :type="expandAll ? 'primary' : 'default'"
        @click="toggleExpandAll"
      >
        {{ expandAll ? '全部折叠' : '全部展开' }}
      </el-button>

      <div class="toolbar-right">
        <el-tag v-if="loading" size="small" type="info">加载中...</el-tag>
        <el-button @click="load">刷新</el-button>
      </div>
    </div>

    <el-alert
      v-if="errorMsg"
      class="rm-error"
      :closable="false"
      :title="errorMsg"
      show-icon
      type="error"
    />

    <div ref="bodyRef" class="rm-body">
      <!-- 左：分组树 -->
      <aside class="rm-tree-pane" :class="{ 'is-collapsed': treeCollapsed }">
        <div class="pane-title">
          <el-button
            class="tree-toggle"
            link
            size="small"
            :title="treeCollapsed ? '展开分组树' : '收起分组树'"
            @click="toggleTreeCollapsed"
          >
            {{ treeCollapsed ? '»' : '«' }}
          </el-button>
          <template v-if="!treeCollapsed">
            资源分组
            <span class="pane-hint">
              {{
                groupMode === 'instance'
                  ? '按实例'
                  : groupMode === 'node'
                    ? '按节点'
                    : '按命名空间'
              }}
            </span>
          </template>
        </div>
        <div v-if="treeCollapsed" class="tree-collapsed-label">分组</div>
        <el-tree
          v-if="!treeCollapsed"
          :key="treeKey"
          class="rm-tree"
          :data="treeData"
          :default-expanded-keys="expandedKeys"
          :expand-on-click-node="false"
          node-key="id"
          @node-click="onTreeClick"
        >
          <template #default="{ data }">
            <!--
              ⚠️ 必须是**单根**列布局：el-tree 的 .el-tree-node__content 是
              display:flex / align-items:center / height:26px，多根节点会被当成
              同一行 flex 排 ⇒ 行、副标题、kind 徽标三者互相压字（2026-12-08 实测）。
            -->
            <div class="tree-item">
              <div class="tree-row">
                <i class="status-dot" :class="data.status"></i>
                <span class="tree-label" :class="{ 'is-group': data.isGroup }">
                  {{ data.label }}
                </span>
                <span class="tree-count">{{ data.count }}</span>
              </div>
              <div v-if="data.isGroup" class="tree-sub">
                {{ data.kindText }}
              </div>
              <div
                v-if="data.isGroup && data.chips.length > 0"
                class="tree-chips"
              >
                <span v-for="c in data.chips" :key="c.kind" class="tree-chip">
                  {{ c.kind }} ×{{ c.count }}
                </span>
              </div>
            </div>
          </template>
        </el-tree>
        <div v-if="!loading && treeData.length === 0" class="rm-empty">
          当前选择范围下没有资源
        </div>
      </aside>

      <!-- 右：SVG 关系画布 -->
      <section v-loading="loading" class="rm-canvas-pane">
        <svg
          ref="svgRef"
          class="rm-svg"
          @pointerdown="onPointerDown"
          @pointerleave="onPointerUp"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @wheel.prevent="onWheel"
        >
          <g :transform="canvasTransform">
            <!-- 分组容器（ELK 复合布局；在边与节点之下，不参与选中） -->
            <g
              v-for="g in layout.groups"
              :key="g.id"
              class="rm-group-box"
              :class="{ 'is-collapsed': g.collapsed }"
            >
              <rect
                class="group-box"
                :height="g.h"
                rx="10"
                :width="g.w"
                :x="g.x"
                :y="g.y"
              />
              <!-- 标题条是唯一的点击热区：整框可点会在拖拽画布时误折叠 -->
              <rect
                class="group-head"
                height="24"
                rx="10"
                :width="g.w"
                :x="g.x"
                :y="g.y"
                @click.stop="toggleGroupCollapse(g.id)"
              >
                <title>
                  {{ g.label }} · {{ g.count }} 个对象（点击{{
                    g.collapsed ? '展开' : '折叠'
                  }}）
                </title>
              </rect>
              <text class="group-caret" :x="g.x + 12" :y="g.y + 17">
                {{ g.collapsed ? '▸' : '▾' }}
              </text>
              <text class="group-label" :x="g.x + 26" :y="g.y + 17">
                {{
                  g.collapsed
                    ? `${g.label} [${g.count}]`
                    : `${g.label} [${g.count}] ${g.subtitle}`
                }}
              </text>
              <!--
                折叠态：框内渲染 Kind 摘要 chips（对齐原版折叠后的形态
                `ConfigMap ×1 / Deployment ×1 / Service ×1`；展开态不渲染，
                成员节点自己就是明细）。最多 4 个，超出由框宽自然裁掉。
              -->
              <g v-if="g.collapsed" class="group-chips">
                <g
                  v-for="(c, i) in g.chips.slice(0, 4)"
                  :key="c.kind"
                  :transform="`translate(${g.x + 26 + i * 96}, ${g.y + 30})`"
                >
                  <rect class="group-chip" height="20" rx="4" width="88" />
                  <text class="group-chip-text" x="8" y="14">
                    {{ truncate(c.kind, 9) }} ×{{ c.count }}
                  </text>
                </g>
              </g>
            </g>

            <g
              v-for="e in layout.edges"
              :key="e.id"
              class="rm-edge"
              :class="[e.category, { 'is-active': isEdgeActive(e) }]"
            >
              <path class="edge-path" :d="e.d" />
              <text
                v-if="shouldShowLabel(e)"
                class="edge-label"
                :x="e.labelX"
                :y="e.labelY - 3"
              >
                {{ truncate(e.label, 14) }}
              </text>
            </g>

            <g
              v-for="n in layout.nodes"
              :key="n.id"
              class="rm-node"
              :class="[
                nodeStatus(n.id),
                {
                  'is-dim': isNodeDim(n.id),
                  'is-hit': searchHitIds.has(n.id),
                  'is-selected': n.id === selectedId,
                },
              ]"
              @click.stop="onCanvasClick(n.node)"
              @contextmenu.prevent.stop="openCtxMenu($event, n.node)"
            >
              <title>{{ n.node.kind }} / {{ n.node.label }}</title>
              <!-- 卡片：白底 + 细边框（对齐原版大卡），状态用左侧色条表达 -->
              <rect
                class="node-box"
                :height="n.h"
                rx="10"
                :width="n.w"
                :x="n.x"
                :y="n.y"
              />
              <rect
                class="node-status-bar"
                :height="n.h - 16"
                rx="2"
                width="3"
                :x="n.x + 8"
                :y="n.y + 8"
              />
              <!-- 左侧六边形 Kind 徽标（原版是六边形 + Kind 图标） -->
              <path
                class="node-hex"
                :d="hexPath(n.x + 40, n.y + n.h / 2, 16)"
              />
              <text class="node-hex-text" :x="n.x + 40" :y="n.y + n.h / 2 + 4">
                {{ kindInitial(n.node.kind) }}
              </text>
              <!-- 两行：eyebrow（Kind / namespace）+ 名称 -->
              <text class="node-kind" :x="n.x + 66" :y="n.y + n.h / 2 - 8">
                {{ n.node.kind
                }}{{ n.node.namespace ? ` / ${n.node.namespace}` : '' }}
              </text>
              <text class="node-name" :x="n.x + 66" :y="n.y + n.h / 2 + 12">
                {{ truncate(n.node.label, 18) }}
              </text>
            </g>
          </g>
        </svg>

        <!-- 节点右键菜单（对齐原版 NodeContextMenu） -->
        <NodeContextMenu
          :items="ctxMenuItems"
          :visible="ctxMenu.visible"
          :x="ctxMenu.x"
          :y="ctxMenu.y"
          @select="onCtxMenuSelect"
        />

        <div v-if="layoutPending && !loading" class="rm-layouting">布局中…</div>

        <div class="rm-notices">
          <div v-if="autoFitClamped && !viewTouched" class="rm-omitted">
            内容较多，已按 {{ Math.round(zoom * 100) }}%
            显示（可读视角）：滚轮缩放 /
            拖拽平移，点小地图可跳转，点「适应屏幕」看全貌。
          </div>
          <div v-if="omittedCount > 0" class="rm-omitted">
            对象较多，画布只渲染关联度最高的 {{ layout.nodes.length }} 个（另有
            {{ omittedCount }} 个未渲染）；可用名称过滤或减少数据源缩小范围。
          </div>
        </div>

        <div class="rm-legend">
          <span class="legend-item"
            ><i class="status-dot success"></i>正常</span
          >
          <span class="legend-item"
            ><i class="status-dot warning"></i>警告</span
          >
          <span class="legend-item"><i class="status-dot error"></i>错误</span>
          <span
            v-if="visibleEdges.length > EDGE_LABEL_LIMIT"
            class="legend-hint"
          >
            关系较多，标签只显示选中对象相关项
          </span>
        </div>

        <!-- 缩略图（对齐原版 150×100） -->
        <svg
          v-if="minimapVisible"
          ref="miniRef"
          class="rm-minimap is-interactive"
          height="100"
          viewBox="0 0 150 100"
          width="150"
          @pointerdown="onMinimapPointerDown"
          @pointerleave="onMinimapPointerUp"
          @pointermove="onMinimapPointerMove"
          @pointerup="onMinimapPointerUp"
        >
          <title>小地图（点击或拖拽定位视口）</title>
          <rect
            v-for="r in minimap"
            :key="r.id"
            class="minimap-node"
            :class="r.st"
            :height="r.h"
            rx="1"
            :width="r.w"
            :x="r.x"
            :y="r.y"
          />
          <rect
            v-if="minimapViewport"
            class="minimap-viewport"
            :height="minimapViewport.h"
            rx="2"
            :width="minimapViewport.w"
            :x="minimapViewport.x"
            :y="minimapViewport.y"
          />
        </svg>

        <div class="rm-controls">
          <el-button size="small" title="缩小" @click="zoomBy(1 / 1.2)">
            −
          </el-button>
          <el-button size="small" title="放大" @click="zoomBy(1.2)">
            +
          </el-button>
          <el-button size="small" title="适应屏幕" @click="onFitToScreenClick">
            适应屏幕
          </el-button>
          <el-button size="small" title="缩放至 100%" @click="zoom100">
            100%
          </el-button>
          <el-button
            :disabled="searchHits.length === 0"
            size="small"
            title="居中到搜索结果"
            @click="centerOnResults"
          >
            居中
          </el-button>
          <el-button
            size="small"
            :title="viewLocked ? '解锁视角' : '锁定视角'"
            :type="viewLocked ? 'primary' : ''"
            @click="toggleViewLock"
          >
            {{ viewLocked ? '已锁定' : '锁定' }}
          </el-button>
          <el-button
            size="small"
            :title="minimapVisible ? '隐藏小地图' : '显示小地图'"
            :type="minimapVisible ? 'primary' : ''"
            @click="toggleMinimap"
          >
            小地图
          </el-button>
          <span class="zoom-value">{{ Math.round(zoom * 100) }}%</span>
        </div>

        <!-- 图规模（对齐原版 graph-size：「当前 N 节点 M 条关系」） -->
        <div v-if="graphSize > 0" class="rm-graph-size">
          当前 {{ visibleNodes.length }} 节点 {{ visibleEdges.length }} 条关系
        </div>

        <div
          v-if="
            !loading && layout.nodes.length === 0 && layout.groups.length === 0
          "
          class="rm-empty rm-empty-canvas"
        >
          {{
            clusterId ? '当前选择范围下没有资源' : '请选择集群以查看资源全景图'
          }}
        </div>
      </section>
    </div>

    <!-- 对象详情抽屉（元数据 / 状态 / YAML / 相关） -->
    <el-drawer v-model="drawerVisible" :size="600" destroy-on-close>
      <template #header>
        <div class="drawer-head">
          <div class="drawer-title">
            <span class="drawer-kind">{{ selectedNode?.kind }}</span>
            <span class="drawer-name">{{ selectedNode?.label }}</span>
            <i class="status-dot" :class="selectedStatus"></i>
          </div>
          <div v-if="selectedNode" class="drawer-sub">
            {{ selectedNode.namespace || '集群级' }} · {{ selectedNode.kind }}
          </div>
          <!-- 对象操作入口（对齐原版抽屉头部的「查看详情 / 编辑」） -->
          <div v-if="selectedNode" class="drawer-actions">
            <el-button
              size="small"
              :disabled="!detailPathOf(selectedNode)"
              @click="
                () => {
                  const p = detailPathOf(selectedNode!);
                  if (p) router.push(p);
                }
              "
            >
              查看详情
            </el-button>
            <el-button
              size="small"
              :disabled="!editPathOf(selectedNode)"
              @click="
                () => {
                  const p = editPathOf(selectedNode!);
                  if (p) router.push(p);
                }
              "
            >
              编辑
            </el-button>
            <el-button
              v-if="WORKLOAD_KINDS.has(selectedNode.kind)"
              size="small"
              @click="restartTarget = selectedNode"
            >
              重启
            </el-button>
            <el-button
              v-if="canScale(selectedNode.kind)"
              size="small"
              @click="scaleTarget = selectedNode"
            >
              伸缩
            </el-button>
            <el-button
              v-if="selectedNode.kind === 'Pod'"
              size="small"
              @click="debugTarget = selectedNode"
            >
              调试容器
            </el-button>
            <el-button size="small" @click="copyNodeYaml(selectedNode!)">
              复制 YAML
            </el-button>
          </div>
        </div>
      </template>

      <el-tabs v-model="detailTab">
        <el-tab-pane label="元数据" name="meta">
          <DetailPanel :rows="metaRows" />
        </el-tab-pane>

        <el-tab-pane label="状态" name="status">
          <div class="sec-title">最近事件</div>
          <div v-if="eventsLoading" class="rel-empty">加载中...</div>
          <div v-else-if="events.length === 0" class="rel-empty">暂无事件</div>
          <ul v-else class="event-list">
            <li
              v-for="e in events"
              :key="e?.id ?? e?.data?.metadata?.uid"
              class="event-item"
            >
              <span
                class="event-type"
                :class="e?.data?.type === 'Warning' ? 'warning' : 'normal'"
              >
                {{ e?.data?.type ?? 'Normal' }}
              </span>
              <span class="event-age">
                {{
                  ageText(
                    e?.data?.lastTimestamp ??
                      e?.data?.metadata?.creationTimestamp,
                  )
                }}
              </span>
              <div class="event-msg">{{ e?.data?.message }}</div>
            </li>
          </ul>

          <template v-if="hasKindDetails">
            <div class="sec-title">对象信息</div>
            <DetailPanel :rows="kindDetails" />
          </template>
          <div v-else class="rel-empty generic-hint">{{ GENERIC_HINT }}</div>
        </el-tab-pane>

        <el-tab-pane label="YAML" name="yaml">
          <pre class="rm-yaml">{{ selectedYaml }}</pre>
        </el-tab-pane>

        <el-tab-pane
          :label="`相关 (${relatedIn.length + relatedOut.length})`"
          name="related"
        >
          <template v-if="relatedIn.length === 0 && relatedOut.length === 0">
            <div class="rel-empty">没有相关资源</div>
          </template>
          <template v-else>
            <template v-if="relatedIn.length > 0">
              <div class="sec-title">
                上游 <span class="sec-hint">指向当前对象</span>
              </div>
              <ul class="rel-list">
                <li
                  v-for="r in relatedIn"
                  :key="r.key"
                  class="rel-item"
                  @click="selectNode(r.otherId)"
                >
                  <span class="rel-dir">入</span>
                  <span class="rel-label">{{ r.label }}</span>
                  <span class="rel-name">{{ r.name }}</span>
                  <span class="rel-sub">{{ r.sub }}</span>
                </li>
              </ul>
            </template>
            <template v-if="relatedOut.length > 0">
              <div class="sec-title">
                下游 <span class="sec-hint">当前对象指向</span>
              </div>
              <ul class="rel-list">
                <li
                  v-for="r in relatedOut"
                  :key="r.key"
                  class="rel-item"
                  @click="selectNode(r.otherId)"
                >
                  <span class="rel-dir">出</span>
                  <span class="rel-label">{{ r.label }}</span>
                  <span class="rel-name">{{ r.name }}</span>
                  <span class="rel-sub">{{ r.sub }}</span>
                </li>
              </ul>
            </template>
          </template>
        </el-tab-pane>
      </el-tabs>
    </el-drawer>

    <!-- 重启工作负载（复用资源页的现成对话框） -->
    <RestartWorkloadDialog
      v-if="restartTarget"
      v-model="restartVisible"
      :api-version="(restartTarget.kubeObject as any)?.apiVersion"
      :cluster="restartTarget.clusterId || clusterId"
      :kind="restartTarget.sourceId"
      :name="restartTarget.label"
      :namespace="restartTarget.namespace"
      :object-kind="restartTarget.kind"
    />

    <!-- 伸缩（读-改-写整个对象，对齐原版 ScaleDialog） -->
    <ScaleDialog
      v-if="scaleTarget"
      v-model="scaleVisible"
      :node="scaleTarget"
      @confirm="load()"
    />

    <!-- 调试容器（ephemeral container，仅 Pod） -->
    <DebugContainerDialog
      v-if="debugTarget"
      v-model="debugVisible"
      :cluster-id="debugTarget.clusterId || clusterId"
      :namespace="debugTarget.namespace"
      :pod-name="debugTarget.label"
    />
  </div>
</template>

<style scoped lang="scss">
.resource-map {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

/* --- 工具条 --- */
.rm-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 10px 12px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-light);
}

.toolbar-select {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}

.count-tag {
  margin-left: 2px;
}

.rm-cluster {
  width: 180px;
}

.rm-namespaces {
  width: 200px;
}

.rm-group,
.rm-status {
  width: 140px;
}

.rm-keyword {
  width: 180px;
}

.toolbar-right {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-left: auto;
}

.source-picker,
.relation-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.picker-actions {
  display: flex;
  gap: 6px;
  align-items: center;
}

.picker-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 320px;
  overflow: auto;
}

/* 数据源分组（原版 8 类目：工作负载 / 存储 / 网络 / … / 自定义资源） */
.picker-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.picker-group-title {
  margin-top: 2px;
  margin-right: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.picker-group .el-checkbox {
  margin-right: 0;
  margin-left: 8px;
}

.rm-error {
  margin: 8px 12px;
}

/* --- 主体 --- */
.rm-body {
  display: flex;
  flex: 1;
  gap: 8px;
  min-height: 0;
  padding: 8px;

  /* 父链没有确定高度（vben 内容区 auto）⇒ 树变高会把整块撑出视口，
     小地图/控件被 overflow:hidden 裁在外面点不到。上限由 observeCanvasAspect() 按
     「视口高 − body 顶距 − 12」运行时写入，避免写死魔法数字。 */
  overflow: hidden;
}

.rm-tree-pane.is-collapsed {
  width: 44px;
  min-width: 44px;
  padding: 6px 4px;
  overflow: hidden;
}

.rm-tree-pane.is-collapsed .pane-title {
  justify-content: center;
}

.tree-collapsed-label {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-align: center;
  letter-spacing: 2px;
  writing-mode: vertical-rl;
}

.rm-tree-pane {
  display: flex;
  flex-direction: column;
  width: 340px;
  min-width: 260px;
  padding: 10px;
  overflow: auto;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.pane-title {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 8px;
  font-weight: 600;
}

.pane-hint {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.rm-tree {
  background: transparent;
}

/* 行高跟随内容：分组行有副标题与 kind 徽标，固定 26px 会把它们挤到相邻行上。 */
.rm-tree :deep(.el-tree-node__content) {
  align-items: flex-start;
  height: auto;
  min-height: 26px;
}

.tree-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  min-width: 0;
  padding: 3px 0;
}

.tree-row {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.tree-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
  white-space: nowrap;
}

.tree-label.is-group {
  font-weight: 600;
}

.tree-count {
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tree-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tree-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px 0 4px;
}

.tree-chip {
  padding: 1px 6px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-radius: 3px;
}

/* --- 状态点 --- */
.status-dot {
  display: inline-block;
  flex: none;
  width: 8px;
  height: 8px;
  background: var(--el-color-success);
  border-radius: 50%;
}

.status-dot.warning {
  background: var(--el-color-warning);
}

.status-dot.error {
  background: var(--el-color-danger);
}

/* --- 画布 --- */
.rm-canvas-pane {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.rm-svg {
  width: 100%;
  height: 100%;
  cursor: grab;
  user-select: none;
}

.rm-svg:active {
  cursor: grabbing;
}

.edge-path {
  fill: none;
  stroke: var(--el-border-color-dark);
  stroke-width: 1.2;
}

.rm-edge.owner .edge-path {
  stroke: var(--el-color-primary);
}

.rm-edge.selector .edge-path {
  stroke: var(--el-color-success);
}

.rm-edge.reference .edge-path {
  stroke: var(--el-color-warning);
}

.rm-edge.rbac .edge-path {
  stroke: var(--el-color-danger);
}

.rm-edge.gateway .edge-path {
  stroke: var(--el-color-info);
}

.rm-edge.storage .edge-path {
  stroke: #9254de;
}

.rm-edge.config .edge-path {
  stroke: #13c2c2;
}

.rm-edge.webhook .edge-path {
  stroke: var(--el-color-danger);
}

.rm-edge.is-active .edge-path {
  stroke-width: 2.6;
}

.edge-label {
  font-size: 10px;
  text-anchor: middle;
  fill: var(--el-text-color-secondary);
  stroke: var(--el-bg-color);
  stroke-width: 3px;
  paint-order: stroke fill;
}

/* --- 节点卡（对齐原版：白底大卡 + 六边形 Kind 徽标 + 左侧状态色条） --- */
.node-box {
  filter: drop-shadow(0 1px 2px rgb(16 24 40 / 8%));
  fill: #fff;
  stroke: var(--el-border-color);
  stroke-width: 1;
}

/* 状态用左侧 3px 色条表达（原版卡面是白的，颜色只出现在图标/状态位）。 */
.node-status-bar {
  fill: var(--el-color-success);
}

.rm-node.warning .node-status-bar {
  fill: var(--el-color-warning);
}

.rm-node.error .node-status-bar {
  fill: var(--el-color-danger);
}

/* 六边形徽标：白底黑框（原版是六边形 + Kind 线框图标，本仓用首字母代替）。 */
.node-hex {
  fill: #fff;
  stroke: var(--el-text-color-primary);
  stroke-width: 1.4;
}

.node-hex-text {
  font-size: 12px;
  font-weight: 600;
  text-anchor: middle;
  fill: var(--el-text-color-primary);
}

.rm-node {
  cursor: pointer;
}

.rm-node.is-selected .node-box {
  stroke-width: 2.4;
}

.rm-node.is-dim {
  opacity: 0.25;
}

/* 搜索命中：描边加粗 + 高亮色（原版是命中高亮、非命中淡化）。 */
.rm-node.is-hit .node-box {
  stroke: var(--el-color-primary);
  stroke-width: 2.4;
}

.node-kind {
  font-size: 11px;
  letter-spacing: 0.2px;
  fill: var(--el-text-color-secondary);
}

.node-name {
  font-size: 13.5px;
  font-weight: 600;
  fill: var(--el-text-color-primary);
}

.node-ns {
  font-size: 11px;
  fill: var(--el-text-color-placeholder);
}

/* --- 分组容器（ELK 复合布局；不参与点击，画在边与节点之下） --- */

/* 注意：不要用 .rm-group —— 工具条的「分组方式」el-select 已占用该 class。 */
.rm-group-box {
  pointer-events: none;
}

.group-box {
  fill: var(--el-fill-color-lighter);
  stroke: var(--el-border-color-light);
  stroke-width: 1;
  stroke-dasharray: 4 3;
}

/* 折叠态：边框更淡，视觉上退成一张标题卡。 */
.rm-group-box.is-collapsed .group-box {
  fill: var(--el-fill-color-blank);
  stroke-dasharray: 2 2;
}

/* 标题条热区（父级 pointer-events:none，这里单独放开）。 */
.group-head {
  pointer-events: all;
  cursor: pointer;
  fill: transparent;
  transition: fill 0.12s;
}

.group-head:hover {
  fill: var(--el-fill-color);
}

/* 折叠态的 Kind 摘要 chips（对齐原版折叠后的框内形态）。 */
.group-chip {
  fill: var(--el-fill-color-light, #f5f7fa);
  stroke: var(--el-border-color, #dcdfe6);
}

.group-chip-text {
  font-size: 11px;
  fill: var(--el-text-color-regular, #606266);
}

.group-caret,
.group-label {
  font-size: 12px;
  font-weight: 600;
  pointer-events: none;
  fill: var(--el-text-color-secondary);
}

.group-caret {
  font-size: 10px;
}

.rm-layouting {
  position: absolute;
  top: 10px;
  right: 10px;
  padding: 4px 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

/* --- 画布浮层 --- */
.rm-legend {
  position: absolute;
  bottom: 10px;
  left: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 6px 10px;
  font-size: 12px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.legend-item {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}

.legend-hint {
  color: var(--el-text-color-secondary);
}

/* --- 缩略图（对齐原版 150×100） --- */
.rm-minimap.is-interactive {
  touch-action: none;
  cursor: crosshair;
}

.minimap-viewport {
  pointer-events: none;
  fill: var(--el-color-primary);
  fill-opacity: 0.12;
  stroke: var(--el-color-primary);
  stroke-width: 1;
}

.rm-minimap {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 5;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.minimap-node {
  fill: var(--el-color-primary-light-5);
  stroke: transparent;
  stroke-width: 1;
}

.minimap-node.warning {
  fill: var(--el-color-warning-light-5);
}

.minimap-node.error {
  fill: var(--el-color-danger-light-5);
}

/* --- 画布控件 --- */
.rm-controls {
  position: absolute;
  right: 10px;
  bottom: 120px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: stretch;
  padding: 6px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.zoom-value {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-align: center;
}

.rm-notices {
  position: absolute;
  top: 10px;
  left: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 46%;
}

.rm-omitted {
  padding: 6px 10px;
  font-size: 12px;
  color: var(--el-color-warning-dark-2);
  background: var(--el-color-warning-light-9);
  border: 1px solid var(--el-color-warning-light-7);
  border-radius: 6px;
}

.rm-empty {
  padding: 24px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
}

.rm-empty-canvas {
  position: absolute;
  top: 50%;
  left: 0;
  width: 100%;
}

/* --- 详情抽屉 --- */
.drawer-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.drawer-title {
  display: flex;
  gap: 8px;
  align-items: center;
}

.drawer-kind {
  padding: 1px 8px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: 4px;
}

.drawer-name {
  font-size: 15px;
  font-weight: 600;
}

.drawer-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.sec-title {
  margin: 16px 0 8px;
  font-weight: 600;
}

.sec-hint {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.rel-empty {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.rel-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.rel-item {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 6px 8px;
  font-size: 13px;
  cursor: pointer;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.rel-item:hover {
  background: var(--el-fill-color-light);
}

.rel-dir {
  font-weight: 600;
  color: var(--el-color-primary);
}

.rel-label {
  color: var(--el-text-color-regular);
}

.rel-name {
  font-weight: 600;
}

.rel-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.event-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.event-item {
  padding: 6px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.event-type {
  margin-right: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.event-type.warning {
  color: var(--el-color-warning);
}

.event-age {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.event-msg {
  margin-top: 2px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  word-break: break-all;
}

.rm-yaml {
  max-height: 60vh;
  padding: 12px;
  overflow: auto;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-lighter);
  border-radius: 6px;
}

/* --- 取数状态横幅（对齐原版 toolbar-banners） --- */
.rm-banner {
  margin: 0 0 6px;
}

/* --- 数据源弹层：计数 / 未缓存角标 --- */
.source-item {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}

.source-count {
  min-width: 20px;
  padding: 0 4px;
  font-size: 11px;
  text-align: center;
}

.source-uncached {
  margin-left: 4px;
  font-size: 11px;
}

/* --- 图规模（原版 graph-size） --- */
.rm-graph-size {
  position: absolute;
  bottom: 8px;
  left: 50%;
  padding: 2px 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
  pointer-events: none;
  background: rgb(255 255 255 / 82%);
  border-radius: 10px;
  transform: translateX(-50%);
}

/* --- 抽屉头部操作入口 --- */
.drawer-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
</style>
