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

import { usePreferences } from '@kubuddy/preferences';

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
import DebugContainerDialog from '#/views/k8s/resource/components/DebugContainerDialog.vue';
import NodeShellDialog from '#/views/k8s/resource/components/NodeShellDialog.vue';
import RestartWorkloadDialog from '#/views/k8s/resource/components/RestartWorkloadDialog.vue';
import YamlViewer from '#/views/k8s/resource/components/YamlViewer.vue';
import { objectDetailPath, podExecPath } from '#/views/k8s/resource/helpers';

import { clusterIdNamespacesParam } from './cacheScope';
import { isUnavailable, probeCapabilities } from './capability';
import NodeContextMenu from './components/NodeContextMenu.vue';
import NodeGlance from './components/NodeGlance.vue';
import ResourceStatusPane from './components/ResourceStatusPane.vue';
import ScaleDialog from './components/ScaleDialog.vue';
import {
  dedupeErrors,
  errorStatus,
  notCachedHint,
  toFetchError,
} from './dataErrors';
import { copyYaml, detailYaml } from './detailYaml';
import { computeFit } from './fitMetrics';
import {
  buildEdges,
  countTreeNodes,
  crdSources,
  DATA_SOURCE_GROUPS,
  dedupeNodes,
  defaultCollapsed,
  defaultSourceIds,
  expandByContext,
  groupByMode,
  layoutGraph,
  selectRenderSubset,
  toNode,
  truncate,
} from './graph';
import { kindIconUrl, kindInitials } from './kubeIcons';
import { layoutWithElk } from './layout-elk';
import { buildRelatedCards } from './relatedCards';
import {
  DEFAULT_RELATION_CATEGORIES,
  RELATION_CATEGORIES,
  RELATION_RULES,
} from './relations';
import { canScale } from './scale';
import { buildCacheStatusFlags, sourceKey } from './sourceMeta';
import { objectStatus } from './status';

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

/**
 * 组折叠箭头（原版 `el-icon collapse-icon` = Element Plus ArrowDown / ArrowRight）。
 *
 * 30895 实测：`<i class="el-icon collapse-icon">` 14×14、color `#6B7280`；
 * 展开是 ArrowDown 的 path，折叠后换成 ArrowRight。这里逐字取同一份 path，
 * 用 `scale(14/1024)` 缩放到 viewBox 1024。
 */
const CARET_DOWN =
  'M831.872 340.864 512 652.672 192.128 340.864a30.59 30.59 0 0 0-42.752 0 29.12 29.12 0 0 0 0 41.6L489.664 714.24a32 32 0 0 0 44.672 0l340.288-331.712a29.12 29.12 0 0 0 0-41.728 30.59 30.59 0 0 0-42.752 0z';
const CARET_RIGHT =
  'M340.864 149.312a30.59 30.59 0 0 0 0 42.752L652.736 512 340.864 831.872a30.59 30.59 0 0 0 0 42.752 29.12 29.12 0 0 0 41.728 0L714.24 534.336a32 32 0 0 0 0-44.672L382.592 149.376a29.12 29.12 0 0 0-41.728 0z';

/** 最近事件最多展示的条数。 */
const EVENT_LIMIT = 5;

/**
 * 画布缩放下限。
 *
 * ELK 复合布局的大图包围盒可达 15000×11000（实测 1279 节点 / 37 个分组容器
 * 时是 15534×11181），1600×900 窗口里要缩到 ≈0.06 才装得下 ⇒ 沿用 0.15 会
 * 让「适应屏幕」只显示左上角一块、右侧大片空白。下限取 0.02 保证大图能整体
 * 入屏，同时仍挡住「缩到看不见」。
 */
const MIN_ZOOM = 0.1;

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
/**
 * 适应屏幕时内容四周留白比例（对齐 vue-flow `fitView` 的 padding 语义）。
 *
 * 原版用 `fitView({padding: 0.1})`，vue-flow 的算法是
 *   zoom = min(W / (contentW × (1 + 2p)), H / (contentH × (1 + 2p)))
 * 实测校验（argus 单命名空间，画布 1600×951、内容 850×390 世界单位）：
 *   1600 / (850 × 1.2) = 1.568 ⇒ 实测节点卡 260 → 408px（缩放 1.569）✓
 * 且内容始终**居中**（实测左右各留 133px、上下各 169px）。
 */
const FIT_PADDING_RATIO = 0.1;

/**
 * 右下「适应屏幕」的 padding（原版 `fitView({padding:.2,duration:300})`）。
 *
 * 左下 vue-flow 的 fit-view 用默认 padding 0.1 ⇒ 两个 fit 的 padding 不同。
 */
const FIT_SCREEN_PADDING_RATIO = 0.2;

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

/* ------------------------------------------------------------------ */
/* 状态                                                                */
/* ------------------------------------------------------------------ */

const clusters = ref<ClusterOpt[]>([]);
/** 集群列表加载失败的原因（空态文案用；空串 = 没失败）。 */
const clustersLoadError = ref<string>('');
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
  // 乱序保护：探测期间已切到别的集群 ⇒ 丢弃（否则 A 的能力会盖掉 B 的源显隐）。
  if (clusterId.value !== cid) return;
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
/** 全部展开 / 折叠（null = 按默认规则）。 */
const expandAll = ref<boolean | null>(null);

/** 最近事件。 */
const events = ref<any[]>([]);
const eventsLoading = ref(false);

/** 详情抽屉 YAML 页的显示开关（对齐原版 KbCodeEditor：默认隐藏两项）。 */
const yamlHideManagedFields = ref(true);
const yamlHideStatus = ref(true);
/** 编辑器主题：跟随界面主题 / 手动主题（对齐原版 ThemeSelector）。 */
const yamlFollowApp = ref(true);
const yamlTheme = ref('base16-light');
/** 跟随全局主题设置（preferences.theme.mode），不再用 VueUse useDark —— 它会用独立的
 * localStorage 键改写 html.dark，覆盖主题设置抽屉的暗色模式。 */
const { isDark: appIsDark } = usePreferences();

/** 编辑器主题选项（对齐原版 ThemeSelector）。 */
const YAML_THEMES = [
  { label: '（深色）material-palenight', value: 'material-palenight' },
  { label: '（深色）nord', value: 'nord' },
  { label: '（深色）yonce', value: 'yonce' },
  { label: '（浅色）neo', value: 'neo' },
  { label: '（浅色）base16-light', value: 'base16-light' },
  { label: '（浅色）paraiso-light', value: 'paraiso-light' },
];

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
  } catch (error) {
    clusters.value = [];
    // 原版区分「集群列表加载失败」与「无可访问的集群」两个空态分支
    // （i18n: clustersLoadFailed / noAccessibleClusters），这里留错误原因供画布空态用。
    clustersLoadError.value = String(
      (error as any)?.message ?? error ?? '',
    ).slice(0, 120);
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
  namespaces.value = [...set].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * 走集群缓存分页拉某一种资源的全部对象。
 *
 * `namespaces` 非空时把命名空间筛选下推给 cluster-cache（ISSUE-169）：原版对
 * 命名空间级与集群级资源都带 `clusterIdNamespaces`，集群级资源（nodes /
 * namespaces / clusterroles …）在选中命名空间时返回 0 条、不画进图。
 * CRD 定义取数不传（原版那条请求不带该参数）。
 */
async function fetchFromCache(
  src: DataSource,
  cid: string,
  namespaces: string[] = [],
): Promise<any[]> {
  const out: any[] = [];
  const pageSize = 200;
  let page = 1;
  while (page <= 50) {
    const res: any = await listClusterCache({
      aliveType: 'alive',
      apiGroup: src.apiGroup,
      clusterId: cid,
      ...clusterIdNamespacesParam(cid, namespaces),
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
  let list: DataSource[];
  try {
    list = crdSources(await fetchFromCache(CRD_SOURCE, cid));
  } catch {
    list = [];
  }
  // 乱序保护：切集群后旧集群的 CRD 响应晚到 ⇒ 丢弃（否则会按旧源表删掉新集群的勾选项）。
  if (clusterId.value !== cid) return;
  crdSourceList.value = list;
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
    const nsScope = namespaceFilter.value;
    const results = await Promise.all(
      sources.map(async (src) => {
        try {
          const cached = await fetchFromCache(src, cid, nsScope);
          if (cached.length > 0) return { items: cached, src };
          // ISSUE-169：集群级资源原版不做直连兜底 —— 缓存按 clusterIdNamespaces
          // 过滤后为空就是空（直连会把 Node / ClusterRole 又拉回来画进图）。
          if (!src.namespaced && nsScope.length > 0) {
            return { items: [] as any[], src };
          }
          const items = await fetchDirectWithFallback(src, cid);
          return { items, src };
        } catch (error) {
          failures.push(toFetchError(error, src.resource));
          return { items: [] as any[], src };
        }
      }),
    );
    // 乱序 / 已切集群保护：只认最后一次请求且集群未变。
    if (seq !== loadSeq || cid !== clusterId.value) return;
    fetchErrors.value = dedupeErrors(failures);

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
    if (seq !== loadSeq || cid !== clusterId.value) return;
    rawNodes.value = dedupeNodes(nodes);
    // 树接口已给出可见命名空间时以它为准（含未勾选数据源的空命名空间）；
    // 树取不到（如无权限/接口失败）才退化为按已加载对象反推。
    if (namespaces.value.length === 0) {
      namespaces.value = [...nsSet].toSorted((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      );
    }
    selectedId.value = '';
    drawerVisible.value = false;
  } catch (error) {
    if (seq !== loadSeq || cid !== clusterId.value) return;
    errorMsg.value = `加载资源失败：${String(error)}`;
    rawNodes.value = [];
  } finally {
    if (seq === loadSeq && cid === clusterId.value) loading.value = false;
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
    // ISSUE-169：命名空间筛选已下推给 cluster-cache；选中命名空间时直接按返回
    // 结果的 namespace 过滤，不再对空 namespace 的集群级对象网开一面。
    return !(ns.length > 0 && !ns.includes(n.namespace));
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
/**
 * 用户对折叠态的覆盖（true = 折叠，false = 展开）。
 *
 * 原版把「手动点过」存在一张 map 里，覆盖默认规则；这里同款。
 */
const collapseOverrides = ref<Record<string, boolean>>({});

/**
 * 当前生效的折叠组 id 集合。
 *
 * 口径对齐原版 applyCollapsed（GraphCanvas-*.js）：
 *   · 默认：直接子节点 > 10 或该组自带边 ⇒ 折叠
 *     （连通分量组必然带边 ⇒ 默认折叠；命名空间组一般不带边 ⇒ 默认展开）；
 *   · 「全部展开 / 全部折叠」是全局态，直接覆盖默认规则；
 *   · 用户手动点过的组，以用户操作为准。
 */
const collapsedGroups = computed<string[]>(() => {
  const out: string[] = [];
  const visit = (n: GraphNode) => {
    if (!n.nodes?.length) return;
    const override = collapseOverrides.value[n.id];
    const collapsed =
      expandAll.value === true
        ? false
        : expandAll.value === false
          ? true
          : (override ?? defaultCollapsed(n));
    if (collapsed) out.push(n.id);
    for (const child of n.nodes) visit(child);
  };
  for (const g of groups.value) visit(g);
  return out;
});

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
  collapseOverrides.value = {
    ...collapseOverrides.value,
    [groupId]: !set.has(groupId),
  };
}

// 换分组方式后旧组 id 不再存在 ⇒ 折叠态整体作废（否则切回来会莫名折叠）。
watch(groupMode, () => {
  collapseOverrides.value = {};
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
  // 画布贴视口底（原版画布 y49..1080 满高）；此前多减 12 留下 12px 白边，
  // 连带小地图与左下控件整体上移 12px。
  const max = Math.max(240, window.innerHeight - top);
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
  const collapsed = collapsedGroups.value
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .join('|');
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
  layoutQueue = layoutQueue.catch(() => undefined).then(runLayout);
}

// 渲染集合的内容或分组树变化即重排；分组树与左侧树同源。
watch(layoutSignature, scheduleLayout, { immediate: true });

/** 被裁掉、未渲染的节点数。 */
const omittedCount = computed(() => renderSet.value.omitted);

/**
 * 图规模 —— 原版用它决定是否显示「全部展开」（Toolbar：`graphSize < 50 && > 0`）。
 *
 * 原版口径（GraphCanvas 里 `l.value = Ca(ue)`，`Ca` 是**递归**计数）：
 * 统计「分组树里的**全部节点**」——组本身 + 组内对象都算，哪怕该组正折叠着、
 * 成员并没有画到画布上。
 *
 * 实测校验（30895，namespaces=argus）：树 = root + 1 命名空间组 + 4 个连通分量组
 * + 56 个成员对象 = 62 > 50 ⇒ 原版**不显示**「全部展开」；而按「渲染后节点 + 边」
 * 算只有 9 ⇒ 会把按钮错误地显示出来（2026-12-12 合并进来的 d7e888b 就是按后者改的，
 * 已按原版口径回改）。
 */
const graphSize = computed(
  // +1 = 原版那棵树的虚拟 root（`Ca({id:'root', nodes:r})` 把 root 也算进去）。
  () => 1 + groups.value.reduce((sum, g) => sum + countTreeNodes(g), 0),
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

/**
 * chips 文本宽度（11px 字号逐字符估算 + 左右 6px 内边距）。
 *
 * 原版 chip 是 el-tag（padding 0 6px、font-size 11px、border 1px）：
 * "Service ×1" 实测 68.4、"ReplicaSet ×11" 90.2、height 18。
 */
function chipWidth(kind: string, count: number): number {
  let text = 0;
  for (const ch of `${kind} ×${count}`) {
    if (ch === ' ') text += 3;
    else if (ch === '×' || /[0-9]/.test(ch)) text += 6.2;
    else if (/[A-Z]/.test(ch)) text += 7.2;
    else text += 5.6;
  }
  return Math.round(text + 14);
}

/**
 * clipPath 的 id（组 id 里带「:」等字符，不能直接做 HTML id）。
 */
function clipId(groupId: string): string {
  return groupId.replaceAll(/[^a-zA-Z0-9_-]/g, '_');
}

/** 计数徽标宽度（原版 el-tag：11px 文本 + 左右 7px 内边距，最小 23）。 */
function badgeWidth(count: number): number {
  return Math.max(23, Math.round(String(count).length * 6.6 + 14));
}

/** 第 i 个 chip 相对组框左边的 x 偏移（逐个累加前面的宽度）。 */
function chipX(
  chips: Array<{ count: number; kind: string }>,
  i: number,
): number {
  let x = 31;
  for (let k = 0; k < i; k += 1) {
    const c = chips[k];
    if (!c) break;
    x += chipWidth(c.kind, c.count) + 3;
  }
  return x;
}

/**
 * 估算 SVG 文本宽度（组标题是 13px / 600，对齐原版 .group-label）。
 *
 * SVG 里拿不到精确文本宽度，而组头的计数徽标与副标题要排在标题文本之后
 * ⇒ 用估算值定位（差几个像素不影响可读性）。
 */
function labelWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[\u4E00-\u9FA5]/.test(ch) ? 13 : 7.2;
  return Math.round(w);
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

/** 元数据：Labels 标签（仅非空时展示）。 */
const metaLabels = computed<string[]>(() => {
  const labels = selectedNode.value?.kubeObject?.metadata?.labels ?? {};
  return Object.entries(labels).map(([k, v]) => `${k}: ${v}`);
});

/** 元数据：Annotations（仅非空时展示，原版逐项 key/value 等宽展示）。 */
const metaAnnotations = computed<Array<{ key: string; value: string }>>(() => {
  const ann = selectedNode.value?.kubeObject?.metadata?.annotations ?? {};
  return Object.entries(ann).map(([key, value]) => ({
    key,
    value: String(value ?? ''),
  }));
});

/** 创建时间（原版只显示存在时的相对时间）。 */
const metaCreatedAt = computed(() =>
  ageText(selectedNode.value?.kubeObject?.metadata?.creationTimestamp),
);

/** 选中对象相关卡片（按对方节点聚合并按原版顺序排序）。 */
const relatedCards = computed(() => {
  const id = selectedId.value;
  if (!id) return [];
  const byId = new Map(visibleNodes.value.map((n) => [n.id, n]));
  return buildRelatedCards(visibleEdges.value, id, byId);
});

/** 选中对象的 YAML（按抽屉开关裁剪 managedFields / status）。 */
const selectedYaml = computed(() =>
  selectedNode.value
    ? detailYaml(selectedNode.value.kubeObject, {
        hideManagedFields: yamlHideManagedFields.value,
        hideStatus: yamlHideStatus.value,
      })
    : '',
);

/** 当前生效的 YAML 编辑器主题（跟随界面主题：亮 base16-light / 暗 material-palenight）。 */
const yamlThemeName = computed(() =>
  yamlFollowApp.value
    ? appIsDark.value
      ? 'material-palenight'
      : 'base16-light'
    : yamlTheme.value,
);

/* ------------------------------------------------------------------ */
/* 交互                                                                */
/* ------------------------------------------------------------------ */

/** 选中一个对象（打开详情抽屉）。 */
function selectNode(id: string) {
  selectedId.value = id;
  detailTab.value = 'meta';
  drawerVisible.value = true;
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
  const items: Array<{ divider?: boolean; key: string; label: string }> = [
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
  if (node.kind === 'Node') {
    items.push(
      { divider: true, key: 'div-node-shell', label: '' },
      { key: 'node-shell', label: 'Node Shell' },
    );
  }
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

/**
 * 编辑页路径：只有路由表里真的注册了该资源的 /edit 页才返回（对齐原版
 * kindToRoute 的 hasEditPage：Pod 等无编辑页的资源抽屉头部不显示「编辑」）。
 */
function editPathOf(node: GraphNode): null | string {
  const d = detailPathOf(node);
  if (!d) return null;
  const edit = `${d}/edit`;
  try {
    const matched = router.resolve(edit).matched;
    const ok = matched.some(
      (rec) =>
        rec.name !== 'FallbackNotFound' &&
        typeof rec.path === 'string' &&
        rec.path.endsWith('/edit'),
    );
    return ok ? edit : null;
  } catch {
    return null;
  }
}

/** Pod 日志页路径。 */
function logPathOf(node: GraphNode): null | string {
  const cid = node.clusterId || clusterId.value;
  if (!cid || !node.namespace || !node.label) return null;
  return `/k8s/${encodeURIComponent(cid)}/api/v1/namespaces/${encodeURIComponent(node.namespace)}/pods/${encodeURIComponent(node.label)}/log`;
}

/** 复制文本到剪贴板（成功/失败提示对齐原版）。
 *
 * ⚠️ 43 双侧实测（2026-12-16，ISSUE-165）：
 *   · 非安全上下文（内网 http）下浏览器没有 `navigator.clipboard`，
 *     原版点「复制」**静默无反应**（不弹任何提示、也不走 execCommand）；
 *   · clipboard API 存在但 writeText 被拒（NotAllowedError）时，
 *     原版弹 `复制失败，请手动选择文本`。
 */
async function copyText(text: string) {
  if (!navigator.clipboard?.writeText) return;
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success('YAML 已复制到剪贴板');
  } catch {
    ElMessage.error('复制失败，请手动选择文本');
  }
}

/** 复制对象 YAML（上下文菜单 / 抽屉 YAML 页共用）。
 *
 * ⚠️ 43 双侧实测（2026-12-17）：原版写进剪贴板的是 js-yaml 默认 `dump` 的输出
 * （单引号、80 列折行、末尾换行），不是编辑器里显示的那份 `detailYaml` 文本。
 */
async function copyNodeYaml(node: GraphNode) {
  await copyText(copyYaml(node.kubeObject ?? {}));
}

/** 抽屉 YAML 页「复制」：复制**完整对象**的 YAML。
 *
 * ⚠️ 43 实测（ISSUE-165）：原版点「复制」拿到的是整份对象（含 `status`），
 * 不受「隐藏 ManagedFields / 隐藏 Status」两个开关影响（开关只改编辑器显示）。
 */
async function copySelectedYaml() {
  const node = selectedNode.value;
  if (!node) return;
  await copyNodeYaml(node);
}

/** 新窗口打开站内路径（对齐原版 DetailsDrawer 的 window.open 行为）。 */
function openInNewTab(path: null | string) {
  if (!path) return;
  const href = router.resolve(path).href;
  window.open(href, '_blank', 'noopener,noreferrer');
}

/** 抽屉头部「查看详情」。 */
function openDetail(node: GraphNode) {
  openInNewTab(detailPathOf(node));
}

/** 抽屉头部「编辑」。 */
function openEdit(node: GraphNode) {
  openInNewTab(editPathOf(node));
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

/** Node Shell 对话框目标（仅 Node）。 */
const nodeShellTarget = ref<GraphNode | null>(null);

/** Node Shell 对话框显隐。 */
const nodeShellVisible = computed({
  get: () => nodeShellTarget.value !== null,
  set: (v: boolean) => {
    if (!v) nodeShellTarget.value = null;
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
  if (key === 'node-shell') {
    nodeShellTarget.value = node;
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
/** 是否已经做过首帧自动「适应屏幕」（只做一次）。 */
let autoFitDone = false;
/**
 * 画布上是否有内容（原版整个 VueFlow 被 `nodes.length>0` 门控，
 * 无内容时小地图 / 缩放控件 / 右下 Panel **都不渲染**）。
 */
const hasCanvasContent = computed(
  () => layout.value.nodes.length > 0 || layout.value.groups.length > 0,
);
/** 画布变换。 */
const canvasTransform = computed(
  () => `translate(${pan.value.x},${pan.value.y}) scale(${zoom.value})`,
);

/**
 * 点阵背景的相位偏移（原版 vue-flow Background 的 patternTransform）。
 * 原版让点阵随画布平移一起走，这里取平移量对间距取模 ⇒ 视觉等价。
 */
const DOT_SPACING = 31.39;
const dotOffset = computed(() => ({
  x: ((pan.value.x % DOT_SPACING) + DOT_SPACING) % DOT_SPACING,
  y: ((pan.value.y % DOT_SPACING) + DOT_SPACING) % DOT_SPACING,
}));

/**
 * 适应屏幕：按内容包围盒缩放并居中。
 *
 * 包围盒口径对齐原版 vue-flow `fitView` 的 `getBoundingBox()`：取**实际渲染节点**
 * （含分组框）的极值包围盒 —— 既要算右下角 max(x+w)，也要算左上角 min(x)。
 * 之前这里用 ELK 根图宽松尺寸（`layout.width/height`，含节点间的额外留白）当内容
 * 尺寸，会比真实包围盒大约 2%，导致首帧缩放比原版小约 2%（ISSUE-164）。
 */
function fitMetrics(
  minZoom: number = MIN_ZOOM,
  padding: number = FIT_PADDING_RATIO,
): null | {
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
  return computeFit({
    boxes,
    height: h,
    maxZoom: MAX_ZOOM,
    minZoom,
    padding,
    width: w,
  });
}

/** 应用「适应屏幕」；返回 fit 是否被可读下限夹住。 */
function fitToScreen(
  minZoom: number = MIN_ZOOM,
  padding: number = FIT_PADDING_RATIO,
): boolean {
  const m = fitMetrics(minZoom, padding);
  if (!m) return false;
  zoom.value = m.zoom;
  pan.value = { x: m.panX, y: m.panY };
  return m.fit < minZoom - 1e-9;
}

/** 工具条「适应屏幕」按钮（用户主动操作 ⇒ 记忆为 fit，之后不再自动适应）。 */
function onFitToScreenClick() {
  viewTouched.value = true;
  persistViewportMode('fit');
  fitToScreen();
}

/**
 * 右下「适应屏幕」（原版 Panel 的第一个按钮，**纯图标**）。
 *
 * 原版产物 `GraphCanvas-C2k9xXte.js` 逐字：
 *   function R(){h.value="fit",localStorage.setItem(l,"fit"),Re(()=>b({padding:.2,duration:300}))}
 * ⇒ 与左下 vue-flow fit-view（padding 0.1）**是两个不同的 fit**，这里按 0.2 实现。
 */
function onFitScreenClick() {
  viewTouched.value = true;
  persistViewportMode('fit');
  fitToScreen(MIN_ZOOM, FIT_SCREEN_PADDING_RATIO);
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
    // 1) 用户上次选了 100% ⇒ 一直用 100%（原版同款记忆；100% 即 fit 基准）。
    // 2) 其余情况按「适应屏幕」铺满（原版同款：首屏即全图，不设可读下限）。
    const m = fitMetrics(MIN_ZOOM);
    if (!m) return;
    zoom.value = m.zoom;
    pan.value = { x: m.panX, y: m.panY };
  });
}

/**
 * 缩放至 100%（绝对缩放 1.0）。
 *
 * 实测原版（30895）：这个按钮是**动作按钮**而非读数 —— 其文案恒为「100%」，
 * 无论当前缩放是 1.569（fit）、2.733（放大两次）还是 0.901；
 * 点它之后节点卡从 408px 变回 260px ⇒ 缩放被设为正好 1.0。
 * 记忆为 100%，原版同键名同语义。
 */
function zoom100() {
  viewTouched.value = true;
  persistViewportMode('100%');
  // 原版 zoomTo(1) = d3 scaleTo(1)：以**视口中心**为锚缩放（不是左上角固定偏移）。
  const el = svgRef.value;
  const rect = el?.getBoundingClientRect();
  const cx = (rect?.width || 800) / 2;
  const cy = (rect?.height || 600) / 2;
  const k = 1 / (zoom.value || 1);
  pan.value = {
    x: cx - (cx - pan.value.x) * k,
    y: cy - (cy - pan.value.y) * k,
  };
  zoom.value = 1;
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

/* --- 节点悬停速览（原版 KubeObjectNode：pointerenter 450ms → NodeGlance） --- */
const hoveredId = ref('');
const hoveredEdgeId = ref('');
const selectedEdgeId = ref('');
let hoverTimer: null | ReturnType<typeof setTimeout> = null;
let hoverLeaveTimer: null | ReturnType<typeof setTimeout> = null;

function clearHoverTimers() {
  if (hoverTimer) {
    clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  if (hoverLeaveTimer) {
    clearTimeout(hoverLeaveTimer);
    hoverLeaveTimer = null;
  }
}

function clearHover() {
  clearHoverTimers();
  hoveredId.value = '';
}

function onNodeHoverEnter(id: string) {
  clearHoverTimers();
  hoverTimer = setTimeout(() => {
    hoveredId.value = id;
  }, 450);
}

function onNodeHoverLeave() {
  if (hoverTimer) {
    clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  hoverLeaveTimer = setTimeout(() => {
    hoveredId.value = '';
  }, 160);
}

function onGlanceEnter() {
  if (hoverLeaveTimer) {
    clearTimeout(hoverLeaveTimer);
    hoverLeaveTimer = null;
  }
}

function onGlanceLeave() {
  onNodeHoverLeave();
}

/** 悬停中的节点（用于模板渲染速览层）。 */
const hoveredGlance = computed(() => {
  const id = hoveredId.value;
  if (!id) return null;
  const n = layout.value.nodes.find((x) => x.id === id);
  if (!n) return null;
  return { node: n.node, target: n };
});

/** 速览层定位：贴在卡片下缘，随平移/缩放走（内容按 zoom 缩放）。 */
const hoveredGlanceStyle = computed(() => {
  const g = hoveredGlance.value;
  if (!g) return undefined;
  const n = g.target;
  return {
    left: `${pan.value.x + n.x * zoom.value}px`,
    top: `${pan.value.y + (n.y + n.h - 1) * zoom.value}px`,
    transform: `scale(${zoom.value})`,
    width: `${n.w}px`,
  };
});

/** 悬停节点排到最后渲染（SVG 没有 z-index 层级控制，靠 DOM 顺序压在最上面）。 */
const orderedNodes = computed(() => {
  const list = layout.value.nodes;
  const hid = hoveredId.value;
  if (!hid || list.every((n) => n.id !== hid)) return list;
  return list.toSorted((a, b) => Number(a.id === hid) - Number(b.id === hid));
});

/** 边：悬停 / 点击选中（对齐原版 hoveredEdgeId / selectedEdgeId）。 */
function edgeClass(e: { id: string }) {
  const hovered = hoveredEdgeId.value === e.id;
  const selected = selectedEdgeId.value === e.id;
  return {
    'is-hovered': hovered,
    'is-selected': selected,
    'is-dimmed': !!hoveredEdgeId.value && !hovered && !selected,
  };
}

function onEdgeClick(e: { id: string }) {
  selectedEdgeId.value = selectedEdgeId.value === e.id ? '' : e.id;
}

function onCanvasBackgroundClick() {
  if (selectedEdgeId.value) selectedEdgeId.value = '';
}

/** 以画布中心为锚按倍数缩放（原版左下角的 ± 图标）。 */
function zoomBy(factor: number) {
  const el = svgRef.value;
  if (!el) return;
  clearHover();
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

/**
 * 图太大时不允许「全部展开」（原版：`if (expandAll && graphSize > 50) expandAll = false`）。
 *
 * 按钮在 graphSize ≥ 50 时本来就不渲染，但用户可能在小图上点了「全部展开」、
 * 再改筛选把图放大 —— 那种情况要退回默认规则，否则一次渲染几百个组。
 */
watch(graphSize, (size) => {
  if (size > 50 && expandAll.value === true) expandAll.value = null;
});

/** 切换「全部展开 / 全部折叠」。 */
function toggleExpandAll() {
  // 三态：默认（按规则）→ 全部展开 → 全部折叠 → 回到默认。
  expandAll.value =
    expandAll.value === null ? true : expandAll.value === true ? false : null;
  collapseOverrides.value = {};
}

/** 滚轮缩放。 */
function onWheel(ev: WheelEvent) {
  if (viewLocked.value) return;
  const el = svgRef.value;
  if (!el) return;
  clearHover();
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
  clearHover();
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

/** 事件请求序号：快速切换选中对象时只认最后一次响应（#86）。 */
let eventSeq = 0;

/** 拉取选中对象的最近事件（集群缓存里的 events，按 involvedObject.uid 过滤）。 */
async function loadEvents(id: string) {
  const seq = ++eventSeq;
  events.value = [];
  if (!id) {
    eventsLoading.value = false;
    return;
  }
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
    // 过期响应（已切到别的对象）直接丢弃，避免把 A 的事件显示在 B 的抽屉里。
    if (seq !== eventSeq || selectedId.value !== id) return;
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
    if (seq === eventSeq) events.value = [];
  } finally {
    if (seq === eventSeq) eventsLoading.value = false;
  }
}

/** 画布缩略图（按内容包围盒等比缩放）。 */
/** 小地图视口（150×100，四周各留 5px）。 */
const MINI_W = 150;
const MINI_H = 100;
const MINI_PAD = 5;

/*
 * 小地图常驻显示（对齐原版：右下角小地图是常驻面板，没有开关按钮）。
 * 曾经有个 minimapVisible 状态位与开关按钮，原版没有 ⇒ 一并去掉。
 */

/** 内容 → 小地图的缩放与偏移（点选/拖拽换算共用）。 */
const minimapGeometry = computed(() => {
  const groups = layout.value.groups;
  const nodes = layout.value.nodes;
  if (groups.length === 0 && nodes.length === 0) {
    return { maxX: 1, maxY: 1, scale: 0 };
  }
  let maxX = 1;
  let maxY = 1;
  for (const g of groups) {
    maxX = Math.max(maxX, g.x + g.w);
    maxY = Math.max(maxY, g.y + g.h);
  }
  for (const n of nodes) {
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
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
  const out: Array<{
    h: number;
    id: string;
    isGroup: boolean;
    st: ObjStatus;
    w: number;
    x: number;
    y: number;
  }> = [];
  const { scale } = minimapGeometry.value;
  if (!scale) return out;
  // 原版 MiniMap 渲染全部 vue-flow 节点：分组容器（info-light-5）+ 对象卡片
  // （成功 primary / warning / error）。
  for (const g of layout.value.groups) {
    out.push({
      h: Math.max(1, g.h * scale),
      id: `g-${g.id}`,
      isGroup: true,
      st: 'success',
      w: Math.max(1, g.w * scale),
      x: MINI_PAD + g.x * scale,
      y: MINI_PAD + g.y * scale,
    });
  }
  const nodes = layout.value.nodes;
  const step = Math.max(1, Math.ceil(nodes.length / 400));
  for (let i = 0; i < nodes.length; i += step) {
    const n = nodes[i];
    if (!n) continue;
    out.push({
      h: Math.max(1, n.h * scale),
      id: n.id,
      isGroup: false,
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

/** 视口外遮罩路径（原版 vue-flow MiniMap：mask-color rgba(0,0,0,.1)）。 */
const minimapMask = computed(() => {
  const vp = minimapViewport.value;
  if (!vp) return '';
  const x1 = Math.max(0, Math.min(MINI_W, vp.x));
  const y1 = Math.max(0, Math.min(MINI_H, vp.y));
  const x2 = Math.max(0, Math.min(MINI_W, vp.x + vp.w));
  const y2 = Math.max(0, Math.min(MINI_H, vp.y + vp.h));
  return `M0 0 H${MINI_W} V${MINI_H} H0 Z M${x1} ${y1} V${y2} H${x2} V${y1} Z`;
});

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
    // 不做「可见集合」过滤：原版把链接里的命名空间**原样**放进筛选
    // （实测链接里有 jumpserver-system，集群里根本不存在该命名空间，
    //  原版仍显示「+39」，本端此前过滤成「+38」）。不存在的命名空间
    // 只会渲染出零个对象，不影响画面。
    const hit = link.namespaces.filter(Boolean);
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

/** 集群准备链序号：快速切集群时只让最后一次的异步链写状态（#89）。 */
let clusterSeq = 0;
/** 命名空间筛选变更的防抖计时器（#75）。 */
let namespaceReloadTimer: ReturnType<typeof setTimeout> | undefined;
/** 集群准备链落定前，namespaceFilter 的批量赋值不触发重新取数（#75）。 */
let namespaceWatchArmed = false;

watch(clusterId, async (cid) => {
  const seq = ++clusterSeq;
  namespaceWatchArmed = false;
  if (namespaceReloadTimer) {
    clearTimeout(namespaceReloadTimer);
    namespaceReloadTimer = undefined;
  }
  namespaceFilter.value = [];
  await loadNamespaces(cid);
  if (seq !== clusterSeq) return;
  // 能力探测要先于源表渲染：没装 Gateway API 的集群不该看到那个空组。
  await loadCapabilities(cid);
  if (seq !== clusterSeq) return;
  // 「自定义资源」组要靠当前集群的 CRD 生成 ⇒ 先把源表补齐再取数。
  await loadCRDSources(cid);
  if (seq !== clusterSeq) return;
  // 深链的命名空间 / 数据源要用上面两份列表校验，校验完才真正取数。
  const sourcesBefore = selectedSources.value;
  applyDeepLink();
  if (seq !== clusterSeq) return;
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
  if (seq !== clusterSeq) return;
  // 深链改了数据源时由 watch(selectedSources) 触发取数，避免重复请求。
  if (selectedSources.value === sourcesBefore) load();
  // 初始（深链 / 默认全选）落定后才允许命名空间筛选变化触发重新取数。
  namespaceWatchArmed = true;
});

/**
 * 命名空间筛选变化 → 防抖后重新取数（#75）。
 *
 * fetchFromCache 把 namespaceFilter 下推为 clusterIdNamespaces：清空筛选后集群级
 * 对象（nodes / namespaces / clusterroles…）需要重新请求才能回来，深链子集扩展到
 * 其他命名空间也需要补拉 —— 仅靠 visibleNodes 的客户端过滤补不回来。
 */
watch(
  namespaceFilter,
  () => {
    if (!namespaceWatchArmed) return;
    if (namespaceReloadTimer) clearTimeout(namespaceReloadTimer);
    namespaceReloadTimer = setTimeout(() => {
      namespaceReloadTimer = undefined;
      load();
    }, 250);
  },
  { deep: true },
);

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

onMounted(async () => {
  window.addEventListener('pointerdown', onDocPointerDown, { capture: true });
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
  if (namespaceReloadTimer) clearTimeout(namespaceReloadTimer);
  clearHoverTimers();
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

    <!--
      工具条（对齐原版 Toolbar 的两段结构）：
      左段 .toolbar-left = 数据源 / 集群 / 命名空间 / 分组方式 / 状态 / 关系类别 /
      全部展开 / 搜索数据源；右段 .toolbar-right = 刷新（窄宽度时整段换行）。
    -->
    <div class="rm-toolbar">
      <div class="rm-toolbar-left">
        <el-popover
          v-model:visible="sourcePickerVisible"
          placement="bottom-start"
          :width="320"
          trigger="click"
        >
          <template #reference>
            <el-button class="rm-source-trigger">
              <svg
                aria-hidden="true"
                class="toolbar-icon"
                viewBox="0 0 1024 1024"
                width="14"
                height="14"
              >
                <path
                  fill="currentColor"
                  d="M160 448a32 32 0 0 1-32-32V160.064a32 32 0 0 1 32-32h256a32 32 0 0 1 32 32V416a32 32 0 0 1-32 32zm448 0a32 32 0 0 1-32-32V160.064a32 32 0 0 1 32-32h255.936a32 32 0 0 1 32 32V416a32 32 0 0 1-32 32zM160 896a32 32 0 0 1-32-32V608a32 32 0 0 1 32-32h256a32 32 0 0 1 32 32v256a32 32 0 0 1-32 32zm448 0a32 32 0 0 1-32-32V608a32 32 0 0 1 32-32h255.936a32 32 0 0 1 32 32v256a32 32 0 0 1-32 32z"
                />
              </svg>
              <span>数据源</span>
              <el-tag class="count-tag" effect="plain" type="info">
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

        <el-select
          v-model="clusterId"
          class="rm-cluster"
          placeholder="选择集群"
        >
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
          <el-option
            v-for="ns in namespaces"
            :key="ns"
            :label="ns"
            :value="ns"
          />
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
            <el-button class="toolbar-select" title="关系类别">
              <svg
                aria-hidden="true"
                class="toolbar-icon"
                viewBox="0 0 1024 1024"
                width="14"
                height="14"
              >
                <path
                  fill="currentColor"
                  d="M640 384v64H448a128 128 0 0 0-128 128v128a128 128 0 0 0 128 128h320a128 128 0 0 0 128-128V576a128 128 0 0 0-64-110.848V394.88c74.56 26.368 128 97.472 128 181.056v128a192 192 0 0 1-192 192H448a192 192 0 0 1-192-192V576a192 192 0 0 1 192-192z"
                />
                <path
                  fill="currentColor"
                  d="M384 640v-64h192a128 128 0 0 0 128-128V320a128 128 0 0 0-128-128H256a128 128 0 0 0-128 128v128a128 128 0 0 0 64 110.848v70.272A192.06 192.06 0 0 1 64 448V320a192 192 0 0 1 192-192h320a192 192 0 0 1 192 192v128a192 192 0 0 1-192 192z"
                />
              </svg>
              <span class="relation-label">关系类别</span>
              <el-tag
                class="count-tag relation-count-tag"
                effect="plain"
                size="small"
                type="info"
              >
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

        <el-button
          v-if="graphSize > 0 && graphSize < 50"
          :type="expandAll ? 'primary' : 'default'"
          @click="toggleExpandAll"
        >
          {{ expandAll ? '全部折叠' : '全部展开' }}
        </el-button>

        <el-input
          v-model="keyword"
          class="rm-keyword"
          clearable
          placeholder="搜索数据源"
        >
          <template #prefix>
            <svg
              aria-hidden="true"
              class="search-icon"
              viewBox="0 0 1024 1024"
              width="14"
              height="14"
            >
              <path
                fill="currentColor"
                d="M795.904 750.72l124.992 124.928a32 32 0 0 1-45.248 45.248L750.656 795.904a416 416 0 1 1 45.248-45.248zM480 832a352 352 0 1 0 0-704 352 352 0 0 0 0 704"
              />
            </svg>
          </template>
        </el-input>
      </div>

      <!-- 右段：刷新（原版右侧仅刷新按钮；搜索框在左段末尾） -->
      <div class="rm-toolbar-right">
        <el-tag v-if="loading" size="small" type="info">加载中...</el-tag>
        <el-button @click="load">
          <svg
            aria-hidden="true"
            class="toolbar-icon"
            viewBox="0 0 1024 1024"
            width="14"
            height="14"
          >
            <path
              fill="currentColor"
              d="M771.776 794.88A384 384 0 0 1 128 512h64a320 320 0 0 0 555.712 216.448H654.72a32 32 0 1 1 0-64h149.056a32 32 0 0 1 32 32v148.928a32 32 0 1 1-64 0v-50.56zM276.288 295.616h92.992a32 32 0 0 1 0 64H220.16a32 32 0 0 1-32-32V178.56a32 32 0 0 1 64 0v50.56A384 384 0 0 1 896.128 512h-64a320 320 0 0 0-555.776-216.384z"
            />
          </svg>
          刷新
        </el-button>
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
      <!-- SVG 关系画布（整幅铺满；原版没有左侧分组树） -->
      <section v-loading="loading" class="rm-canvas-pane">
        <svg
          ref="svgRef"
          class="rm-svg"
          @click="onCanvasBackgroundClick"
          @pointerdown="onPointerDown"
          @pointerleave="onPointerUp"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @wheel.prevent="onWheel"
        >
          <defs>
            <!--
              裁剪盒：折叠组的 chips 行。原版 chips 是 `.group-summary`（overflow:
              auto hidden，宽 344 = 360 − 2×8、位于组头下方 28px）⇒ 内容超出组框
              宽度就被截断。这里用同尺寸的 clipPath 复刻该行为。
            -->
            <clipPath
              v-for="g in layout.groups"
              :id="`rm-clip-${clipId(g.id)}`"
              :key="`clip-${g.id}`"
            >
              <rect
                :height="g.collapsed ? 24 : g.h"
                :width="Math.max(0, g.w - 16)"
                :x="g.x + 8"
                :y="g.collapsed ? g.y + 26 : g.y"
              />
            </clipPath>
            <!--
              画布点阵背景（对齐原版 vue-flow `<Background pattern="dots" />`）：
              间距 31.39px、圆点 r=0.78、填充 #81818a；patternTransform 跟随平移量，
              所以点阵跟内容一起移动（与原版一致）。
            -->
            <pattern
              id="rm-dots"
              height="31.39"
              patternUnits="userSpaceOnUse"
              width="31.39"
              :patternTransform="`translate(${dotOffset.x}, ${dotOffset.y})`"
            >
              <circle cx="0.8" cy="0.8" fill="#81818a" r="0.8" />
            </pattern>
          </defs>

          <!-- 点阵背景铺满视口（在内容变换之外） -->
          <rect
            class="rm-dots-bg"
            fill="url(#rm-dots)"
            height="100%"
            width="100%"
          />

          <g :transform="canvasTransform">
            <!--
              分组容器（嵌套：命名空间组 → 连通分量组 → 对象卡片）。
              对齐原版 GroupNode：连通分量用 Share 图标、计数徽标 = 直接子节点数、
              展开态才显示副标题、折叠态显示 Kind 摘要 chips。
            -->
            <g
              v-for="g in layout.groups"
              :key="g.id"
              class="rm-group-box"
              :class="{ 'is-collapsed': g.collapsed, 'is-cc': g.isCc }"
            >
              <rect
                class="group-box"
                :height="g.h"
                rx="4"
                :width="g.w"
                :x="g.x"
                :y="g.y"
              />
              <!-- 标题条是唯一的点击热区：整框可点会在拖拽画布时误折叠 -->
              <!-- 原版 group-header 是 HTML div，`.group-label` 是
                   `<span class="group-label" title="<name>">`（30895 实测）⇒ 浏览器原生悬停提示走的是
                   **DOM 属性** title，不进入 textContent。复刻这里是 SVG `<text>`：HTML title 属性对 SVG
                   不生效，只能加 SVG `<title>` 子元素——但那是文本节点、会进入 textContent，让组名变成
                   「kube-system kube-system」。两端只能二选一：
                     · 加 `<title>` ⇒ 悬停有提示，但组名文本重复（上一轮实测后回退）；
                     · 不加 ⇒ 组名文本与原版一致，悬停无原生提示（当前选择，与 rm-node 同一口径：
                       悬停提示由速览卡承担）。
                   记档：资源全景图组标题缺浏览器原生悬停提示（见 ISSUES 遗留项）。 -->
              <rect
                class="group-head"
                height="20"
                rx="4"
                :width="g.w - 22"
                :x="g.x + 11"
                :y="g.y + 7"
                @click.stop="toggleGroupCollapse(g.id)"
              />
              <!-- 连通分量组：Share 图标（原版 cc-icon），其余用折叠箭头 -->
              <g
                v-if="g.isCc"
                class="group-cc-icon"
                :transform="`translate(${g.x + 14}, ${g.y + 10})`"
              >
                <circle cx="-4" cy="-4" r="2" />
                <circle cx="-4" cy="4" r="2" />
                <circle cx="5" cy="0" r="2" />
                <path d="M-2.2 -3 L3.6 -0.6 M-2.2 3 L3.6 0.6" />
              </g>
              <!-- 折叠箭头：原版 el-icon collapse-icon（14px、#6B7280、展开朝下 /
                   折叠朝右）。30895 实测：i.el-icon 14×14，svg viewBox 0 0 1024 1024，
                   path 为 Element Plus ArrowDown，折叠后换成 ArrowRight。 -->
              <g
                v-else
                class="group-caret"
                :transform="`translate(${g.x + 11}, ${g.y + 10}) scale(${14 / 1024})`"
              >
                <path
                  fill="currentColor"
                  :d="g.collapsed ? CARET_RIGHT : CARET_DOWN"
                />
              </g>
              <text class="group-label" :x="g.x + 31" :y="g.y + 22">
                {{ g.label }}
              </text>
              <!-- 计数徽标（原版 group-count-badge = 直接子节点数） -->
              <!-- 计数徽标：原版 el-tag info plain（h20 / pad 0 7px / r4 / 白底灰边） -->
              <g
                class="group-badge"
                :transform="`translate(${g.x + 42 + labelWidth(g.label)}, ${g.y + 7})`"
              >
                <rect height="20" rx="4" :width="badgeWidth(g.count)" />
                <text :x="badgeWidth(g.count) / 2" y="14">
                  {{ g.count }}
                </text>
              </g>
              <!-- 副标题只在展开态显示（原版 group-subtitle-text，30895 实测 11px #6B7280） -->
              <text
                v-if="!g.collapsed && g.subtitle"
                class="group-subtitle"
                :x="g.x + 48 + labelWidth(g.label) + badgeWidth(g.count)"
                :y="g.y + 22"
              >
                {{ g.subtitle }}
              </text>
              <!-- 折叠态：框内渲染 Kind 摘要 chips（对齐原版 group-summary） -->
              <g
                v-if="g.collapsed"
                class="group-chips"
                :clip-path="`url(#rm-clip-${clipId(g.id)})`"
              >
                <g
                  v-for="(c, i) in g.chips"
                  :key="c.kind"
                  :transform="`translate(${g.x + chipX(g.chips, i)}, ${g.y + 31})`"
                >
                  <rect
                    class="group-chip"
                    height="18"
                    rx="4"
                    :width="chipWidth(c.kind, c.count)"
                  />
                  <text class="group-chip-text" x="7" y="13">
                    {{ c.kind }} ×{{ c.count }}
                  </text>
                </g>
              </g>
            </g>

            <g
              v-for="e in layout.edges"
              :key="e.id"
              class="rm-edge"
              :class="[
                e.category,
                { 'is-active': isEdgeActive(e) },
                edgeClass(e),
              ]"
              @click.stop="onEdgeClick(e)"
              @mouseenter="hoveredEdgeId = e.id"
              @mouseleave="hoveredEdgeId = ''"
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
              v-for="n in orderedNodes"
              :key="n.id"
              class="rm-node"
              :class="[
                nodeStatus(n.id),
                {
                  'is-dim': isNodeDim(n.id),
                  'is-expanded': n.id === hoveredId,
                  'is-hit': searchHitIds.has(n.id),
                  'is-selected': n.id === selectedId,
                },
              ]"
              @click.stop="onCanvasClick(n.node)"
              @contextmenu.prevent.stop="openCtxMenu($event, n.node)"
              @pointerenter="onNodeHoverEnter(n.id)"
              @pointerleave="onNodeHoverLeave()"
              :aria-label="`${n.node.kind} ${n.node.label}`"
              role="button"
            >
              <!--
                原版副标题的 title 是 DOM **属性**（`title="Service / argocd"`），
                不是子元素 ⇒ 此处不放 SVG `<title>` 子节点：它会被算进节点 textContent，
                让节点文字变成「Service / kuboardService / kuboardkb-chartrepo」。
                悬停提示改由 NodeGlance 速览卡承担（与原版一致）。
              -->
              <!--
                卡片：260×80、圆角 8、白底细边框（对齐原版 `.kube-object-node`）。
                异常态整卡按状态色填充（原版 warning=#FF8807 / error=#F56C6C）。
              -->
              <rect
                class="node-box"
                :height="n.h"
                rx="8"
                :width="n.w"
                :x="n.x"
                :y="n.y"
              />
              <!-- 状态徽标：异常态右上角圆形 ⓘ（对齐原版 status-badge） -->
              <g
                v-if="nodeStatus(n.id) !== 'success'"
                class="node-badge"
                :transform="`translate(${n.x + n.w - 5}, ${n.y + 5})`"
              >
                <circle r="13" />
                <text y="5">i</text>
              </g>
              <!-- Kind 图标：原版 KubeIcon 的真实资源图标（42×42） -->
              <image
                v-if="kindIconUrl(n.node.kind)"
                class="node-icon"
                :href="kindIconUrl(n.node.kind)"
                height="42"
                width="42"
                :x="n.x + 12"
                :y="n.y + n.h / 2 - 21"
              />
              <text
                v-else
                class="node-icon-fallback"
                :x="n.x + 33"
                :y="n.y + n.h / 2 + 5"
              >
                {{ kindInitials(n.node.kind) }}
              </text>
              <!-- 两行：eyebrow（Kind / namespace）+ 名称 -->
              <text class="node-kind" :x="n.x + 66" :y="n.y + n.h / 2 - 8">
                {{ n.node.kind
                }}{{ n.node.namespace ? ` / ${n.node.namespace}` : '' }}
              </text>
              <text class="node-name" :x="n.x + 66" :y="n.y + n.h / 2 + 12">
                {{ truncate(n.node.label, 24) }}
              </text>
            </g>
          </g>
        </svg>

        <!-- 节点悬停速览（原版 NodeGlance：450ms 后在卡片下方展开） -->
        <div v-if="hoveredGlance" class="rm-glance-layer">
          <div
            class="rm-glance-card"
            :style="hoveredGlanceStyle"
            @pointerenter="onGlanceEnter"
            @pointerleave="onGlanceLeave"
          >
            <NodeGlance :cluster-id="clusterId" :node="hoveredGlance.node" />
          </div>
        </div>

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
          <div v-if="omittedCount > 0" class="rm-omitted">
            对象较多，画布只渲染关联度最高的 {{ layout.nodes.length }} 个（另有
            {{ omittedCount }} 个未渲染）；可用名称过滤或减少数据源缩小范围。
          </div>
        </div>

        <!-- 缩略图（对齐原版 150×100） -->
        <!--
          小地图（原版 vue-flow MiniMap：150×100）。
          原版参数：pannable=false、zoomable=false ⇒ **不可拖拽也不可缩放**，
          原版也没有 <title> 提示文案 ⇒ 此处去掉 is-interactive / 拖拽事件与 title。
        -->
        <div v-if="hasCanvasContent" class="rm-minimap-wrap">
          <svg
            class="rm-minimap"
            height="100"
            viewBox="0 0 150 100"
            width="150"
          >
            <rect
              v-for="r in minimap"
              :key="r.id"
              class="minimap-node"
              :class="r.isGroup ? 'group' : r.st"
              :height="r.h"
              rx="1"
              :width="r.w"
              :x="r.x"
              :y="r.y"
            />
            <path
              v-if="minimapMask"
              class="minimap-mask"
              :d="minimapMask"
              fill-rule="evenodd"
            />
          </svg>
        </div>

        <!-- 左下角缩放控件（对齐原版 vue-flow controls：放大 / 缩小 / 适应 / 锁定） -->
        <div v-if="hasCanvasContent" class="rm-zoom-controls">
          <el-button size="small" title="放大" @click="zoomBy(1.2)">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path
                d="M8 3v10M3 8h10"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
          </el-button>
          <el-button size="small" title="缩小" @click="zoomBy(1 / 1.2)">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path
                d="M3 8h10"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
          </el-button>
          <el-button size="small" title="适应屏幕" @click="onFitToScreenClick">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path
                d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </el-button>
          <el-button
            size="small"
            :title="viewLocked ? '解锁视角' : '锁定视角'"
            :type="viewLocked ? 'primary' : ''"
            @click="toggleViewLock"
          >
            <!--
              原版第 4 个画布控件 = vue-flow 的 interactive 按钮（图标在 lock / unlock 之间切换），
              字形取自原版 vue-flow 图标集（style-D7AHmKC4.js）。
            -->
            <svg
              v-if="viewLocked"
              viewBox="0 0 25 32"
              width="12"
              height="15"
              aria-hidden="true"
            >
              <path
                fill="currentColor"
                d="M21.333 10.667H19.81V7.619C19.81 3.429 16.38 0 12.19 0 8 0 4.571 3.429 4.571 7.619v3.048H3.048A3.056 3.056 0 0 0 0 13.714v15.238A3.056 3.056 0 0 0 3.048 32h18.285a3.056 3.056 0 0 0 3.048-3.048V13.714a3.056 3.056 0 0 0-3.048-3.047zM12.19 24.533a3.056 3.056 0 0 1-3.047-3.047 3.056 3.056 0 0 1 3.047-3.048 3.056 3.056 0 0 1 3.048 3.048 3.056 3.056 0 0 1-3.048 3.047zm4.724-13.866H7.467V7.619c0-2.59 2.133-4.724 4.723-4.724 2.591 0 4.724 2.133 4.724 4.724v3.048z"
              />
            </svg>
            <svg
              v-else
              viewBox="0 0 25 32"
              width="12"
              height="15"
              aria-hidden="true"
            >
              <path
                fill="currentColor"
                d="M21.333 10.667H19.81V7.619C19.81 3.429 16.38 0 12.19 0c-4.114 1.828-1.37 2.133.305 2.438 1.676.305 4.42 2.59 4.42 5.181v3.048H3.047A3.056 3.056 0 0 0 0 13.714v15.238A3.056 3.056 0 0 0 3.048 32h18.285a3.056 3.056 0 0 0 3.048-3.048V13.714a3.056 3.056 0 0 0-3.048-3.047zM12.19 24.533a3.056 3.056 0 0 1-3.047-3.047 3.056 3.056 0 0 1 3.047-3.048 3.056 3.056 0 0 1 3.048 3.048 3.056 3.056 0 0 1-3.048 3.047z"
              />
            </svg>
          </el-button>
        </div>

        <!-- 右下角：缩放比例 + 居中（对齐原版 custom-controls） -->
        <!--
          右下 Panel（原版 custom-controls）：适应屏幕（纯图标）/ 100% / 居中到搜索结果。
        -->
        <div v-if="hasCanvasContent" class="rm-view-controls">
          <el-button size="small" title="适应屏幕" @click="onFitScreenClick">
            <!-- Element Plus Aim（原版 ElIconAim）字形逐字取自原版产物 -->
            <svg
              viewBox="0 0 1024 1024"
              width="14"
              height="14"
              aria-hidden="true"
            >
              <path
                fill="currentColor"
                d="M512 896a384 384 0 1 0 0-768 384 384 0 0 0 0 768m0 64a448 448 0 1 1 0-896 448 448 0 0 1 0 896"
              />
            </svg>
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
        </div>

        <!--
          空态对齐原版五种分支（i18n: emptyLoading / clustersLoadFailed(+Hint) /
          emptyNoAccessibleCluster(+Hint) / emptyNoCluster / empty）——
          原版按「加载中 / 集群列表加载失败 / 无可访问集群 / 未选集群 / 范围内无资源」
          给不同文案，复刻此前只有后两种（未选集群 / 无资源）。
        -->
        <div
          v-if="
            loading || (layout.nodes.length === 0 && layout.groups.length === 0)
          "
          class="rm-empty rm-empty-canvas"
        >
          <template v-if="loading">正在加载资源数据...</template>
          <template v-else-if="clustersLoadError">
            集群列表加载失败
            <div class="rm-empty-hint">
              无法获取集群列表（{{
                clustersLoadError
              }}）。这是接口请求故障，请稍后重试；若持续失败请检查后端服务与网络。
            </div>
          </template>
          <template v-else-if="clusters.length === 0">
            无可访问的集群
            <div class="rm-empty-hint">
              当前账号没有任何集群的访问权限，请联系管理员
            </div>
          </template>
          <template v-else-if="!clusterId">请选择集群以查看资源全景图</template>
          <template v-else>当前选择范围下没有资源</template>
        </div>
      </section>
    </div>

    <!-- 对象详情抽屉（元数据 / 状态 / YAML / 相关，对齐原版 DetailsDrawer） -->
    <el-drawer
      v-model="drawerVisible"
      class="rm-detail-drawer"
      size="60%"
      destroy-on-close
    >
      <template #header>
        <div v-if="selectedNode" class="drawer-header">
          <img
            v-if="kindIconUrl(selectedNode.kind)"
            alt=""
            class="drawer-icon"
            height="32"
            :src="kindIconUrl(selectedNode.kind)"
            width="32"
          />
          <div class="drawer-title">
            <div class="title-primary">
              {{ selectedNode.kind || '资源' }} / {{ selectedNode.label }}
            </div>
            <div class="title-sub">
              {{
                selectedNode.namespace
                  ? `${selectedNode.namespace} · ${selectedNode.kind}`
                  : selectedNode.kind
              }}
            </div>
          </div>
          <div v-if="detailPathOf(selectedNode)" class="drawer-actions">
            <el-button size="small" text @click="openDetail(selectedNode)">
              <svg
                aria-hidden="true"
                class="btn-icon"
                viewBox="0 0 16 16"
                width="14"
                height="14"
              >
                <path
                  d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4S1.5 8 1.5 8Z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.3"
                />
                <circle
                  cx="8"
                  cy="8"
                  fill="none"
                  r="1.8"
                  stroke="currentColor"
                  stroke-width="1.3"
                />
              </svg>
              查看详情
            </el-button>
            <el-button
              v-if="editPathOf(selectedNode)"
              size="small"
              text
              type="primary"
              @click="openEdit(selectedNode)"
            >
              <svg
                aria-hidden="true"
                class="btn-icon"
                viewBox="0 0 16 16"
                width="14"
                height="14"
              >
                <path
                  d="M2.5 13.5h11M10.8 2.9l2.3 2.3-7.4 7.4-2.9.6.6-2.9z"
                  fill="none"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="1.3"
                />
              </svg>
              编辑
            </el-button>
          </div>
        </div>
      </template>

      <el-tabs v-model="detailTab" class="detail-tabs">
        <el-tab-pane label="元数据" name="meta">
          <template v-if="selectedNode">
            <el-descriptions border :column="2" size="small">
              <el-descriptions-item :span="2" label="名称">
                {{ selectedNode.label }}
              </el-descriptions-item>
              <el-descriptions-item label="类型">
                {{ selectedNode.kind || '-' }}
              </el-descriptions-item>
              <el-descriptions-item label="命名空间">
                {{ selectedNode.namespace || '-' }}
              </el-descriptions-item>
              <el-descriptions-item :span="2" label="UID">
                <span class="text-mono">{{ selectedNode.id }}</span>
              </el-descriptions-item>
              <el-descriptions-item :span="2" label="集群">
                {{ selectedNode.clusterId || clusterId || '-' }}
              </el-descriptions-item>
              <el-descriptions-item
                v-if="metaCreatedAt"
                :span="2"
                label="创建时间"
              >
                {{ metaCreatedAt }}
              </el-descriptions-item>
            </el-descriptions>

            <div v-if="metaLabels.length > 0" class="details-section">
              <h4 class="details-section-title">Labels</h4>
              <div class="details-tags">
                <el-tag
                  v-for="label in metaLabels"
                  :key="label"
                  size="small"
                  type="info"
                >
                  {{ label }}
                </el-tag>
              </div>
            </div>

            <div v-if="metaAnnotations.length > 0" class="details-section">
              <h4 class="details-section-title">Annotations</h4>
              <div class="details-annotations">
                <div
                  v-for="ann in metaAnnotations"
                  :key="ann.key"
                  class="annotation-item"
                >
                  <span class="annotation-key">{{ ann.key }}</span>
                  <span class="annotation-value">{{ ann.value }}</span>
                </div>
              </div>
            </div>
          </template>
        </el-tab-pane>

        <el-tab-pane label="状态" name="status">
          <ResourceStatusPane
            v-if="selectedNode"
            :events="events"
            :events-loading="eventsLoading"
            :node="selectedNode"
          />
        </el-tab-pane>

        <el-tab-pane label="YAML" name="yaml">
          <div class="yaml-toolbar">
            <el-button size="small" @click="copySelectedYaml">
              <svg
                aria-hidden="true"
                class="btn-icon"
                viewBox="0 0 16 16"
                width="14"
                height="14"
              >
                <rect
                  fill="none"
                  height="8.5"
                  rx="1"
                  stroke="currentColor"
                  stroke-width="1.2"
                  width="8.5"
                  x="5"
                  y="5"
                />
                <path
                  d="M3.5 10.5h-.8a1 1 0 0 1-1-1V3.4a1 1 0 0 1 1-1h6.1a1 1 0 0 1 1 1v.9"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.2"
                />
              </svg>
              复制
            </el-button>
          </div>
          <div class="yaml-controls">
            <div class="yaml-hide-fields">
              <el-checkbox v-model="yamlHideManagedFields" size="small">
                隐藏 ManagedFields
              </el-checkbox>
              <el-checkbox v-model="yamlHideStatus" size="small">
                隐藏 Status
              </el-checkbox>
            </div>
            <div class="theme-selector">
              <span class="theme-label">跟随界面主题</span>
              <el-switch v-model="yamlFollowApp" size="small" />
              <span class="theme-label">编辑器主题</span>
              <el-select
                v-model="yamlTheme"
                class="theme-select"
                :disabled="yamlFollowApp"
                size="small"
              >
                <el-option
                  v-for="t in YAML_THEMES"
                  :key="t.value"
                  :label="t.label"
                  :value="t.value"
                />
              </el-select>
            </div>
          </div>
          <YamlViewer
            height="560px"
            :theme="yamlThemeName"
            :value="selectedYaml"
          />
        </el-tab-pane>

        <el-tab-pane :label="`相关 (${relatedCards.length})`" name="related">
          <div v-if="relatedCards.length === 0" class="rel-empty">
            没有相关资源
          </div>
          <div v-else class="related-resources">
            <div
              v-for="c in relatedCards"
              :key="c.key"
              class="related-card"
              @click="selectNode(c.nodeId)"
            >
              <el-tag
                class="direction-tag"
                effect="dark"
                size="small"
                :type="
                  c.direction === 'out'
                    ? 'primary'
                    : c.direction === 'in'
                      ? 'success'
                      : 'warning'
                "
              >
                {{
                  c.direction === 'out'
                    ? '上游'
                    : c.direction === 'in'
                      ? '下游'
                      : '双向'
                }}
              </el-tag>
              <img
                v-if="kindIconUrl(c.kind)"
                alt=""
                class="related-icon"
                height="32"
                :src="kindIconUrl(c.kind)"
                width="32"
              />
              <div class="related-text">
                <div class="related-kind">{{ c.kind || '?' }}</div>
                <div class="related-name">{{ c.label }}</div>
                <div v-if="c.namespace" class="related-ns">
                  {{ c.namespace }}
                </div>
                <div v-if="c.relationText" class="related-rel">
                  {{ c.relationText }}
                </div>
              </div>
            </div>
          </div>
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

    <!-- Node Shell（仅 Node，右键菜单「Node Shell」打开） -->
    <NodeShellDialog
      v-if="nodeShellTarget"
      v-model="nodeShellVisible"
      :cluster-id="nodeShellTarget.clusterId || clusterId"
      :node-name="nodeShellTarget.label"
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
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-light);
}

.toolbar-select {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  justify-content: flex-start;
  width: 180px;
}

.toolbar-icon {
  flex-shrink: 0;
  margin-right: 5px;
  vertical-align: -2px;
}

.relation-label {
  margin: 0 4px 0 2px;
}

.count-tag {
  margin-left: 2px;
}

.relation-count-tag {
  margin-left: auto;
}

.rm-cluster {
  width: 180px;
}

.rm-namespaces {
  width: 180px;
}

.rm-group,
.rm-status {
  width: 180px;
}

.rm-keyword {
  flex: 0 1 220px;
  width: 220px;
  min-width: 0;
}

.rm-keyword :deep(.el-input__wrapper) {
  width: 100%;
}

.rm-keyword :deep(.el-input__prefix) {
  margin-right: 4px;
}

.search-icon {
  color: var(--el-text-color-placeholder);
}

.rm-source-trigger {
  display: inline-flex;
  gap: 0;
  align-items: center;
  padding: 8px 16px;
}

.rm-source-trigger .count-tag {
  padding: 0 6px;
  margin-left: 4px;
}

.toolbar-right {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-left: auto;
}

/*
 * 工具条两段结构（对齐原版 Toolbar）：
 *   左段 = 数据源 / 集群 / 命名空间 / 状态 / 关系类别 / 全部展开；
 *   右段 = 搜索数据源 + 刷新，**整段换行到第二行**（原版 1440 宽下的同款排布）。
 */
.rm-toolbar-left {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.rm-toolbar-right {
  display: flex;
  flex: 0 0 auto;
  flex-shrink: 0;
  gap: 8px;
  align-items: center;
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
  padding: 0;

  /* 父链没有确定高度（vben 内容区 auto）⇒ 画布变高会把整块撑出视口，
     小地图/控件被 overflow:hidden 裁在外面点不到。上限由 observeCanvasAspect() 按
     「视口高 − body 顶距 − 12」运行时写入，避免写死魔法数字。 */
  overflow: hidden;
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
  border: none;
  border-radius: 0;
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

.rm-edge {
  cursor: pointer;
  transition: opacity 0.15s;
}

.rm-edge .edge-path {
  fill: none;
  stroke: var(--el-border-color);
  stroke-width: 1.5;
  transition:
    stroke 0.15s,
    stroke-width 0.15s;
}

.rm-edge:hover .edge-path,
.rm-edge.is-hovered .edge-path,
.rm-edge.is-selected .edge-path,
.rm-edge.is-active .edge-path {
  stroke: var(--el-color-primary);
}

.rm-edge:hover .edge-path,
.rm-edge.is-hovered .edge-path {
  stroke-width: 2;
}

.rm-edge.is-selected .edge-path {
  stroke-width: 2.5;
}

.rm-edge.is-dimmed {
  opacity: 0.2;
}

.edge-label {
  font-size: 10px;
  text-anchor: middle;
  fill: var(--el-text-color-secondary);
  stroke: var(--el-bg-color);
  stroke-width: 3px;
  paint-order: stroke fill;
}

/* --- 节点卡（对齐原版 `.kube-object-node`：白底大卡 + 真实 Kind 图标 + 状态徽标） --- */
.node-box {
  filter: drop-shadow(0 1px 3px rgb(16 24 40 / 8%));
  fill: #fff;
  stroke: #e5e7eb;
  stroke-width: 1;
}

/* 异常态整卡填充状态色（原版 warning=#FF8807 / error=#F56C6C，字色保持可读）。 */
.rm-node.warning .node-box {
  fill: #ff8807;
  stroke: #ff8807;
}

.rm-node.error .node-box {
  fill: #f56c6c;
  stroke: #f56c6c;
}

/*
 * 状态徽标：右上角 26px 实心圆盘 + 白色 ⓘ。
 *
 * 原版实测（30895 的 `.status-badge`）：26×26、圆角 50%、右上角偏移
 * top:-8px / right:-8px（即中心落在卡片角上、一半探出卡外）、
 * warning 底色 rgb(255,136,7)、error 底色 #F56C6C、图标白色。
 */
.node-badge circle {
  fill: #ff8807;
  stroke: #ff8807;
  stroke-width: 1;
}

.rm-node.error .node-badge circle {
  fill: #f56c6c;
  stroke: #f56c6c;
}

.node-badge text {
  font-size: 14px;
  font-weight: 700;
  text-anchor: middle;
  fill: #fff;
}

/* Kind 图标（42×42，原版 KubeIcon 同尺寸）。 */
.node-icon {
  color: #0fbe8f;
}

.node-icon-fallback {
  font-size: 13px;
  font-weight: 600;
  text-anchor: middle;
  fill: var(--el-text-color-primary);
}

.rm-node {
  cursor: pointer;
}

.rm-node:hover .node-box,
.rm-node.is-expanded .node-box {
  stroke: var(--el-color-primary);
}

.rm-node.is-selected .node-box {
  filter: drop-shadow(0 0 3px rgb(64 158 255 / 18%));
  stroke: var(--el-color-primary);
  stroke-width: 2;
}

.rm-node.is-expanded .node-box {
  filter: drop-shadow(0 8px 24px rgb(0 0 0 / 18%));
  stroke-width: 1.6;
}

/* 搜索未命中：原版 .is-search-miss = grayscale(.7) + opacity .18。 */
.rm-node.is-dim {
  opacity: 0.18;
  filter: grayscale(0.7);
}

/* 搜索命中：原版 .is-search-hit = 主色描边 + 3px 光环。 */
.rm-node.is-hit .node-box {
  stroke: var(--el-color-primary);
  stroke-width: 2;
}

.rm-node.is-hit {
  filter: drop-shadow(0 0 3px rgb(64 158 255 / 25%));
}

/* 副标题 / 名称：对齐原版 .node-subtitle（12px #6B7280）/ .node-label（14px 500 #1F2329）。 */
.node-kind {
  font-size: 12px;
  letter-spacing: 0.2px;
  fill: #6b7280;
}

.node-name {
  font-size: 14px;
  font-weight: 500;
  fill: #1f2329;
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

/* 原版连通分量组：透明无框（.group-node.is-connected-component），
   名称 12px / 500 / regular，副标题斜体；折叠态也不降低透明度。 */
.rm-group-box.is-cc .group-box {
  fill: transparent;
  stroke: none;
}

.rm-group-box.is-cc .group-label {
  font-size: 12px;
  font-weight: 500;
  fill: var(--el-text-color-regular);
}

.rm-group-box.is-cc .group-subtitle {
  font-style: italic;
}

/* 原版命名空间组折叠态 opacity .7。 */
.rm-group-box.is-collapsed:not(.is-cc) {
  opacity: 0.7;
}

/* 组框：原版 `.group-node` 实测 = 底色 #F9FAFB、1px 虚线 #E5E7EB、圆角 4px；
   折叠态与展开态**同一套**样式（原版不区分）。 */
.group-box {
  fill: #f9fafb;
  stroke: #e5e7eb;
  stroke-width: 1;
  stroke-dasharray: 3 3;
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

/* 折叠态的 Kind 摘要 chips（原版 el-tag info plain：白底 + #C8C9CC 边 + 11px 灰字）。 */
.group-chip {
  fill: #fff;
  stroke: #c8c9cc;
  stroke-width: 1;
}

.group-chip-text {
  font-size: 11px;
  fill: #909399;
}

.group-label {
  font-size: 13px;
  font-weight: 600;
  pointer-events: none;
  fill: #1f2329;
}

/* 折叠箭头：原版 el-icon collapse-icon 14px / color #6B7280（30895 实测）。 */
.group-caret {
  pointer-events: none;
  fill: #6b7280;
}

/* 组计数徽标：原版 el-tag info plain（白底 / 灰边 / 灰字）。 */
.group-badge rect {
  fill: #fff;
  stroke: #c8c9cc;
  stroke-width: 1;
}

.group-badge text {
  font-size: 11px;
  text-anchor: middle;
  fill: #909399;
}

/* 副标题（原版 group-subtitle-text，仅展开态显示：30895 实测 11px #6B7280）。 */
.group-subtitle {
  font-size: 11px;
  fill: #6b7280;
}

/* 连通分量图标（原版 cc-icon = Share 图标）。 */
.group-cc-icon circle {
  fill: var(--el-text-color-regular, #606266);
}

.group-cc-icon path {
  fill: none;
  stroke: var(--el-text-color-regular, #606266);
  stroke-width: 1.2;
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

/* --- 缩略图（对齐原版 150×100） --- */
.rm-minimap.is-interactive {
  touch-action: none;
  cursor: crosshair;
}

.minimap-mask {
  pointer-events: none;
  fill: rgb(0 0 0 / 10%);
}

/* 外框按原版实测复刻：content-box 150×103 + 1px 边框 ⇒ 152×105，
   底部/右侧各距画布 15px（原版 VueFlow MiniMap 容器里 inline svg 的基线留白 3px）。 */
.rm-minimap-wrap {
  position: absolute;
  right: 15px;
  bottom: 15px;
  z-index: 5;
  box-sizing: content-box;
  width: 150px;
  height: 103px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  opacity: 0.85;
}

.rm-minimap {
  display: block;
  width: 150px;
  height: 100px;
}

.minimap-node {
  fill: var(--el-color-primary);
  stroke: transparent;
  stroke-width: 1;
}

.minimap-node.group {
  fill: var(--el-color-info-light-5);
}

.minimap-node.warning {
  fill: var(--el-color-warning);
}

.minimap-node.error {
  fill: var(--el-color-danger);
}

/* 节点悬停速览层（覆盖在 SVG 之上，内容按 zoom 缩放）。 */
.rm-glance-layer {
  position: absolute;
  inset: 0;
  z-index: 8;
  pointer-events: none;
}

.rm-glance-card {
  position: absolute;
  box-sizing: border-box;
  padding: 0 10px 10px;
  pointer-events: auto;
  background: var(--el-bg-color);
  border: 1px solid var(--el-color-primary);
  border-top: 0;
  border-radius: 0 0 8px 8px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 18%);
  transform-origin: top left;
  transition: opacity 0.12s;
}

.rm-glance-card :deep(.node-glance) {
  padding: 8px;
  margin-top: 6px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
}

/* --- 画布控件（对齐原版 vue-flow 面板位置） --- */

/* 左下角：放大 / 缩小 / 适应屏幕 / 锁定（原版 vue-flow__controls）。 */
.rm-zoom-controls {
  position: absolute;
  bottom: 15px;
  left: 15px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 0;
  overflow: hidden;
  background: transparent;
  border: none;
  border-radius: 0;
  box-shadow: 0 0 2px 1px rgb(0 0 0 / 8%);
}

.rm-zoom-controls :deep(.el-button) {
  box-sizing: border-box;
  width: 26px;
  height: 27px;
  padding: 0;
  margin: 0;
  background: var(--el-bg-color);
  border: 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  border-radius: 0;
  box-shadow: none;
}

.rm-zoom-controls :deep(.el-button:last-child) {
  border-bottom: 0;
}

/* 右下角：缩放比例 + 居中（原版 custom-controls，压在小地图下缘）。 */
.rm-view-controls {
  position: absolute;
  right: 15px;
  bottom: 15px;
  z-index: 6;
  display: flex;
  gap: 10px;
  align-items: center;
}

.rm-view-controls :deep(.el-button + .el-button) {
  margin-left: 0;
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

/* 空态的补充说明（对齐原版 emptyNoAccessibleClusterHint / clustersLoadFailedHint）。 */
.rm-empty-hint {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

/* --- 详情抽屉（对齐原版 DetailsDrawer：宽 60% / 2 列描述 / 等宽注解） --- */
:deep(.rm-detail-drawer .el-drawer__header) {
  align-items: center;
  padding: 12px 20px;
  margin-bottom: 0;
}

:deep(.rm-detail-drawer .el-drawer__body) {
  padding: 0;
}

.drawer-header {
  display: flex;
  flex: 1;
  gap: 12px;
  align-items: center;
  min-width: 0;
}

.drawer-icon {
  flex: none;
}

.drawer-title {
  min-width: 0;
}

.title-primary {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 18px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.title-sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.drawer-actions {
  display: flex;
  flex: none;
  flex-shrink: 0;
  gap: 8px;
  align-items: center;
  margin-left: auto;
}

.btn-icon {
  margin-right: 4px;
  vertical-align: -2px;
}

.detail-tabs {
  padding: 0 16px 16px;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.details-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 16px;
}

.details-section-title {
  padding-bottom: 6px;
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--el-border-color-light);
}

.details-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.details-annotations {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 220px;
  overflow-y: auto;
}

.annotation-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 8px;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.annotation-key {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 600;
  color: var(--el-color-primary);
  word-break: break-all;
}

.annotation-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: var(--el-text-color-regular);
  word-break: break-all;
  white-space: pre-wrap;
}

.rel-empty {
  padding: 32px;
  font-size: 14px;
  color: var(--el-text-color-secondary);
  text-align: center;
}

.related-resources {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 8px;
  padding: 16px;
}

.related-card {
  position: relative;
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 10px 12px;
  cursor: pointer;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  transition: all 0.15s;
}

.related-card:hover {
  background: var(--el-bg-color);
  border-color: var(--el-color-primary);
}

.direction-tag {
  flex-shrink: 0;
}

.related-icon {
  flex: none;
}

.related-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.related-kind {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  opacity: 0.8;
}

.related-name {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 14px;
  font-weight: 500;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.related-ns {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.related-rel {
  margin-top: 2px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: var(--el-color-primary);
}

.yaml-toolbar {
  display: flex;
  justify-content: flex-end;
  padding: 8px 4px 4px 0;
}

.yaml-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  justify-content: space-between;
  min-height: 38px;
  padding: 4px 8px;
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
  border-radius: 4px;
}

.yaml-hide-fields {
  display: flex;
  gap: 12px;
  align-items: center;
}

.theme-selector {
  display: flex;
  gap: 6px;
  align-items: center;
}

.theme-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.theme-select {
  width: 190px;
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
</style>
