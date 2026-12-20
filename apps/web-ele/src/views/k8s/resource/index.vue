<script setup lang="ts">
import type { FilterConditions } from './nodeFilters';
import type { CacheStatusItem, ScopeMode } from './scope';

/**
 * 通用 K8s 资源页（承接菜单里所有 /k8s/** 列表路由）。
 *
 * vben 化要点：
 *  - 表格用 **VbenVxeGrid**（vxe-table）⇒ 列/分页 schema 化；
 *  - 列定义来自「资源描述表」columns.ts ⇒ 一套页面覆盖 100+ 资源类型；
 *    每种资源的列名对齐原版表头（语义对拍门按标签比对）。
 *  - 左侧集群选择器 + 右侧筛选区沿用 KuBuddy 的交互语义。
 *
 * 通用资源页支撑的三条 cluster-cache 端点（上游消费点逐条对齐）：
 *  - `resource-name-to-kind`：命名空间级判定兜底 + 「API 参考」链接用 preferredVersion
 *    （上游 k8sList-BThXqX87.js 的 preferredVersion 口径）；
 *  - `crd-printer-columns`：**未在 columns.ts 登记**的资源（CRD 实例）追加打印列
 *    + 「完整列 / 精简列」开关（上游 index-DYdIBwaa.js）；
 *  - `DELETE cluster-cache`：缓存里「已删除对象」（有 deleteTime）的执行删除走清缓存
 *    而不是 K8s 删除（上游 index-DDJmL92w.js 的 ge() 分支）。
 *
 * ⚠️ 路由有两族形态（见 helpers.ts）：族 A = /k8s/api/{resource}（无路径参数），
 *    族 B = /k8s/:clusterId/{group}/:version[/namespaces/:ns]/{resource}。
 *    ⇒ 资源定位一律走 resolveResourceContext(route)（按 route pattern 判族）。
 */
import type {
  ClusterKindInfo,
  CrdPrinterColumn,
} from '#/api/core/cluster-cache-ext';

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { IconifyIcon } from '@kubuddy/icons';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import {
  getCacheStatus,
  listClusterCache,
  listK8sObjectDirectly,
  unwrapList,
} from '#/api/core/cluster';
import {
  crdPrinterColumns,
  deleteClusterCacheItems,
} from '#/api/core/cluster-cache-ext';
import {
  k8sDeletePath,
  k8sGetPath,
  k8sList,
  k8sNamespaces,
  k8sPatchPath,
  k8sPostPath,
  k8sPutPath,
} from '#/api/core/k8s';
import { restartWorkload } from '#/api/core/k8s-ops';
import AuthIcon from '#/components/AuthIcon.vue';
import KbRowAction from '#/components/KbRowAction.vue';
import { useClusterStore } from '#/store/cluster';
import { useMenuStore } from '#/store/menu';
import { useScopeStore } from '#/store/scope';
import { searchColsForViewport, viewportWidth } from '#/utils/searchCollapse';
import {
  markSortStates,
  patchVxeA11y,
  watchSortStates,
} from '#/utils/vxe-a11y';

import {
  adaptiveProfileOf,
  baseMinWidth,
  pickOptional,
  WIDE_VIEWPORT,
} from './columnBudget';
import {
  apiRefUrl,
  columnsOf,
  DEFAULT_COLUMNS,
  officialDocUrl,
  relativeTime,
  RESOURCE_COLUMNS,
  toRow,
} from './columns';
import CreateResourceDialog from './components/CreateResourceDialog.vue';
import ExportCsvDialog from './components/ExportCsvDialog.vue';
import KbDeleteTimePicker from './components/KbDeleteTimePicker.vue';
import KbEmptyState from './components/KbEmptyState.vue';
import KbFilterBar from './components/KbFilterBar.vue';
import KbObjectName from './components/KbObjectName.vue';
import KbScopeBar from './components/KbScopeBar.vue';
import KbTimeZonePicker from './components/KbTimeZonePicker.vue';
import NodeCapacityStrip from './components/NodeCapacityStrip.vue';
import ScopeTree from './components/ScopeTree.vue';
import ServiceProxyDialog from './components/ServiceProxyDialog.vue';
import { kindToResource } from './detailHelpers';
import ResourceExpandedRow from './expand/index.vue';
import {
  fullApiVersion,
  objectDetailPath,
  resolveKindInfo,
  resolveNamespaced,
  resolveResourceContext,
  routePatternOf,
  versionOnly,
} from './helpers';
import { createInflightGate } from './inflight';
import { labelPatchBody, labelPatchPath, parseLabelLines } from './labelBatch';
import { isDirectListPage, listPageKey } from './listFamily';
import { LIST_PAGE_SIZES, listPageSize } from './listPageSize';
import {
  countConditions,
  emptyFilterConditions,
  matchesFilterConditions,
} from './nodeFilters';
import { resolvePageCluster } from './pageCluster';
import {
  buildPrinterColumns,
  fillPrinterCells,
  PRINTER_COLUMN_EXTRA,
} from './printerColumns';
import { readyCellOf } from './readyCell';
import {
  buildScopeQuery,
  cacheStatusOf,
  countScopes,
  createScopeOf,
  firstScopeOf,
  formatTime,
  groupRowsByCluster,
  hasScope,
  normalizeScopes,
  parseScopeQuery,
  scopeLabelOf,
} from './scope';
import { guessTimeZone, toRfc3339InZone } from './timeRange';

import './styles/list.css';
// 表头排序控件（button.caret-wrapper，EP 同款视觉）—— 全局样式。
import '#/styles/kb-sort.css';

defineOptions({ name: 'K8sResourceList' });

const route = useRoute();
const router = useRouter();
const clusterStore = useClusterStore();
const menuStore = useMenuStore();

/** 从 URL 取单值字符串参数（重复参数取第一个；数组形状时取首项）。 */
function queryString(value: unknown): string {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === 'string' ? v : '';
}

/**
 * 深链回填：名称（`?name=api`）。
 * 对齐原版 30895 实测（2026-12-19）：`/k8s/api/pods?name=api` 打开后名称框里就是 `api`。
 */
const keyword = ref(queryString(route.query.name));
/** 「创建时间」范围（缓存族筛选项；value-format = YYYY-MM-DD HH:mm:ss）。 */
const TIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
/** 深链回填：创建时间范围（`?createTime=2026-01-01 00:00:00,2026-12-31 00:00:00`）。 */
function parseCreateTimeQuery(value: unknown): [string, string] | null {
  const parts = queryString(value).split(',');
  if (parts.length !== 2) return null;
  const [start, end] = parts.map((p) => p.trim());
  if (!start || !end) return null;
  if (!TIME_RE.test(start) || !TIME_RE.test(end)) return null;
  return [start, end];
}
const createTime = ref<[string, string] | null>(
  parseCreateTimeQuery(route.query.createTime),
);
/** 「时区」：把创建时间范围换算成后端要的 RFC3339（原版默认浏览器时区）。 */
const timeZone = ref(guessTimeZone());
/** 「异常负载优先显示」开关（原版默认「是」）。 */
const abnormalFirst = ref(true);
/** 高级筛选区：原版「展开 / 合并」按钮控制，展开后多出 时区 + 异常负载优先显示。 */
/**
 * 高级筛选区（时区 + 异常负载优先显示）是否展开。
 *
 * ⚠️ 原版**默认就是展开态**：20 环境用全新无痕浏览器会话（chromedriver 每次
 *    newSession ⇒ localStorage 全新）首采资源页，筛选项直接是 4 项
 *    「名称 / 创建时间 / 时区 / 异常负载优先显示」，刷新后仍是 4 项
 *    ⇒ 不是持久化出来的状态，而是默认值。复刻此前默认收起 ⇒ 与原版不一致。
 */
/**
 * 高级筛选区默认**收起**（2026-12-10 20 环境活体原版实测修正）。
 *
 * 原版资源页默认只显示「名称 / 创建时间」两项，点「展开」才出现「时区」与
 * 「异常负载优先显示」（探针 kb_probe_filter_controls.mjs：展开前后对比）。
 *
 * ⚠️ 此前按 43 环境首采结论设成默认展开（ref(true)）⇒ 20 环境下 14+ 个页面
 *    比原版多出「时区」「异常负载优先显示」两项，工具条按钮文案也从「展开」变成「合并」。
 */
const advancedOpen = ref(false);

/**
 * 视口宽（筛选收起断点用；与 auth/集群页同一口径 —— 窗口宽 + xl=1920，
 * 见 utils/searchCollapse.ts 抬头注释）。
 */
const viewport = ref(viewportWidth());
function onResourceViewportResize() {
  viewport.value = viewportWidth();
}
onMounted(() => window.addEventListener('resize', onResourceViewportResize));
onBeforeUnmount(() =>
  window.removeEventListener('resize', onResourceViewportResize),
);
/**
 * 原版搜索区的**列口径**（2026-12-11 从原版 v4.3.7.2 产物反查 + 20 环境活体实测）：
 *   1. 进入搜索区的列 = 有 `search.el` 或 `search.render` 的列
 *      （原版 ProTable：`columns.filter(c => c.search?.el || c.search?.render)`）
 *      ⇒ 名称（el=input）恒在；创建时间 / 时区 / 异常负载优先显示只在**缓存族**有内容
 *      （原版 u.isCached 门控），直连族页搜索区只有「名称」。
 *   2. 收起态可见项数 = Grid `cols[断点] − 1`（操作区占第一行最后一格），
 *      cols = {xs:1,sm:2,md:2,lg:3,xl:4}，断点按 window.innerWidth（xl=1920）。
 *   3. 「展开 / 合并」按钮出现 ⟺ 搜索列数 ≥ cols[断点]
 *      （3 项页：lg 有、xl 无；4 项页：lg/xl 都有）。
 *   4. 点「展开」⇒ collapsed=false ⇒ 全部搜索项可见，按钮文案 展开 ↔ 合并。
 */
/** 原版 events 页（events 组件传 show-delete-time + 类型列带 search.el='select'）。 */
const isEventsPage = computed(
  () => listPageKey(ctx.value.apiGroup, ctx.value.resource) === '/events',
);

/**
 * 搜索项序列（**按原版 search.order 排**，带 span）—— 原版 ProTable 的 Grid
 * 按「累计 span ≥ cols[断点]」折叠：超出列数的项整项隐藏（不是按序号计数）。
 *   · 普通资源页：名称(100) → 创建时间(200) → 时区(201) → 异常负载优先显示(202)
 *   · events 页（原版传 search-order-name=300 / create-time=2 / delete-time=1）：
 *     失效时间(1，**span=2**) → 创建时间(2) → 时区(3) → 类型(105) → 名称(300)
 *     ⇒ lg 只露「失效时间」（它跨 2 列），xl 露「失效时间 + 创建时间」。
 */
const searchItems = computed(() => {
  // 资源上下文未就绪（首屏路由还没解析完）⇒ 一项都不给，避免先闪一版
  // 「通用资源页」形态再切到本页形态（原版是按页拆组件，无此中间态）。
  if (!ctx.value.resource) return [];
  if (isEventsPage.value && cachedUi.value) {
    return [
      { key: 'deleteTime', span: 2 },
      { key: 'createTime', span: 1 },
      { key: 'timeZone', span: 1 },
      { key: 'type', span: 1 },
      { key: 'name', span: 1 },
    ];
  }
  const items: { key: string; span: number }[] = [{ key: 'name', span: 1 }];
  if (cachedUi.value) {
    items.push({ key: 'createTime', span: 1 }, { key: 'timeZone', span: 1 });
  }
  if (showAbnormalFirst.value) items.push({ key: 'abnormal', span: 1 });
  return items;
});
/** 「展开 / 合并」按钮是否出现（原版口径：搜索列累计 span ≥ cols[断点]）。 */
const searchToggleVisible = computed(() => {
  const cols = searchColsForViewport(viewport.value);
  const total = searchItems.value.reduce((sum, i) => sum + i.span, 0);
  return total >= cols;
});
/**
 * 某个搜索项在收起态是否可见（原版 Grid 的 index 口径）：按**累计 span** 与
 * cols[断点] 比较 —— 累计达到列数的项及其后项都隐藏。
 */
function searchItemVisible(key: string): boolean {
  if (advancedOpen.value) return true;
  const items = searchItems.value;
  const idx = items.findIndex((i) => i.key === key);
  if (idx === -1) return false;
  const cols = searchColsForViewport(viewport.value);
  let cumulative = 0;
  for (let i = 0; i <= idx; i++) cumulative += items[i]?.span ?? 0;
  return cumulative < cols;
}
/** 搜索项的视觉序号（原版按 search.order 排；DOM 顺序不同 ⇒ 用 flex order 对齐）。 */
function searchOrder(key: string): number {
  const idx = searchItems.value.findIndex((i) => i.key === key);
  return idx === -1 ? 0 : idx + 1;
}

/**
 * 原版 force-direct 页（只有 namespaces）：原版横幅条件是
 * `!forceDirect && isCached != null` ⇒ force-direct 页**缓存/直查横幅整个不渲染**
 * （r9 原版 namespaces 工具栏无「缓存生效」也无「直接查询」）。
 * 复刻里 forceDirect ≡ directList && cachedUi（其余直连族 cachedUi=false ⇒ 横幅照旧）。
 */
const forceDirect = computed(() => directList.value && cachedUi.value);

/** 原版 datetimerange 的 defaultTime（选日期时补的时分秒）。 */
const CREATE_TIME_DEFAULT = [
  new Date(2000, 1, 1, 0, 0, 0),
  new Date(2000, 2, 1, 23, 59, 59),
];

/** 「异常负载优先显示」的请求参数（原版 W()：用户点了排序就强制 false）。 */
function abnormalFirstParam(): string {
  if (sortBy.value && sortDir.value) return 'false';
  return abnormalFirst.value ? 'true' : 'false';
}

/** 「创建时间」范围 ⇒ createTimeStart / createTimeEnd（结束补 999 毫秒）。 */
function createTimeParams(): Record<string, string> {
  const range = createTime.value;
  if (!range || range.length !== 2) return {};
  const start = toRfc3339InZone(range[0], timeZone.value, 0);
  const end = toRfc3339InZone(range[1], timeZone.value, 999);
  return start && end ? { createTimeStart: start, createTimeEnd: end } : {};
}

const allRows = ref<Record<string, any>[]>([]);
const loading = ref(false);

/**
 * 服务端分页状态（每页条数 = 原版默认 20；取证与踩坑见 ./listPageSize 的注释）。
 *
 * 此前一次拉 1000 条：密文这类「单对象很大」的资源单次载荷 8.78 MB
 * （69 个 Secret 全量 data），请求在慢链路上被丢弃 ⇒ 页面落到「已加载 0 条」
 * 且等 120 秒仍是空。改服务端分页后同样一页降到 1.7 MB 以内（2026-12-04 实测）。
 */
const PAGE_SIZE = listPageSize();
const pageNum = ref(1);
/**
 * 每页条数：深链 `?pageSize=50` 回填（原版 30895 实测：只认档位内的数字；不在档位就忽略）。
 * 默认档 = `PAGE_SIZE`（视口自适应）⇒ 等于默认时**不写**进 URL（原版实测：
 * 50 → 再选回 20，地址栏的 `pageSize` 就消失了 ⇒ `?pageSize=20` 也不写）。
 */
const parsedSize = Number(queryString(route.query.pageSize));
const pageSize = ref(
  LIST_PAGE_SIZES.includes(parsedSize) ? parsedSize : PAGE_SIZE,
);

/**
 * 把筛选/分页状态写回地址栏（对齐原版 30895 实测，2026-12-19）。
 *
 * 原版行为（43 双侧探针 `/tmp/u1_orig.json` … `/tmp/u6_orig.json`）：
 *   · 只有三样东西进 URL：`pageSize`（≠ 默认档时）、`name`（点「查询」时）、
 *     `createTime`（点「查询」时，值 `YYYY-MM-DD HH:mm:ss,YYYY-MM-DD HH:mm:ss`，空格编码成 +）。
 *   · 排序、页码、在输入框里打字、清空输入框：**都不动地址栏**；
 *     点「重置」只清掉 `name` / `createTime`，`pageSize` 保留。
 *   · 刷新 / 深链带 query 打开 ⇒ 名称框、创建时间范围、每页条数都回填（u4 实测）。
 *
 * ⚠️ 这里用 `history.replaceState` 而不是 `router.replace`：vben 按全路径（含 query）
 * 当视图 key，router 一改 query 整页就重建（precedent：views/config/systemconfigs、
 * views/k8s/resourceMap 同一处理）。
 */
function syncListQuery() {
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(route.query)) {
    if (k === 'name' || k === 'createTime' || k === 'pageSize') continue;
    if (typeof v === 'string' && v !== '') query[k] = v;
  }
  if (pageSize.value !== PAGE_SIZE) query.pageSize = String(pageSize.value);
  if (keyword.value.trim()) query.name = keyword.value.trim();
  const range = createTime.value;
  if (range && range.length === 2 && range[0] && range[1]) {
    query.createTime = `${range[0]},${range[1]}`;
  }
  const href = router.resolve({ path: route.path, query }).href;
  window.history.replaceState(window.history.state, '', href);
}
/**
 * 服务端排序（ISSUE-138）。
 *
 * 原版表头是**服务端**排序：点「创建时间」发
 * `cluster-cache?…&orderBy=creationTime&sortOrder=asc`（复刻此前点表头零请求）。
 * 其余列原版不可排（pods/nodes/services/configmaps/deployments… 实测只有创建时间），
 * 所以这里只开这一列，orderBy 缺省仍走 `name`（大体积 helm Secret 不挤首页）。
 */
const sortBy = ref('');
const sortDir = ref<'' | 'asc' | 'desc'>('');
/** 防止「自己调 grid.sort 同步图标」再次触发 sortChange 造成递归。 */
let applyingSort = false;
/** 服务端返回的总条数（分页器据此渲染页数）。 */
const totalRows = ref(0);
/** 直连 apiserver 兜底得到的整份列表（缓存里没有该资源时用，翻页复用不重复拉）。 */
const directRows = ref<Record<string, any>[]>([]);
/** 直连族（k8sList）的游标：有值 ⇒ 还能「加载更多」。 */
const directToken = ref<null | string>(null);
const directLoadingMore = ref(false);
/** 在飞去重闸门（同 key 重复触发不再并发，避免一次拉 2–3 份大包）。 */
const inflight = createInflightGate();
/** 取数序号：晚到的旧页响应据此丢弃，避免把上一页内容盖到当前页上。 */
let loadSeq = 0;
/** 本次取数的状态签名（key = 签名 [+ force 后缀]）。 */
const requestKey = computed(() =>
  JSON.stringify([
    queryKey.value,
    pageNum.value,
    pageSize.value,
    namespaced.value,
    sortBy.value,
    sortDir.value,
  ]),
);

/**
 * 范围状态（对齐上游 treeActiveNodes + listPageMode，见 store/scope.ts）。
 *
 * 为什么不放组件本地 ref：上游是**全局**状态 —— 切到别的列表页范围还在，
 * 且多选按「名称空间级 / 集群级」分桶。放本地每次进页面都会丢，等于换了行为。
 */
const scopeStore = useScopeStore();
/** 范围模式：多范围（勾选集群/名称空间树）/ 单范围（集群 + 名称空间）。 */
const scopeMode = computed<ScopeMode>({
  get: () => scopeStore.listPageMode,
  set: (mode) => scopeStore.setMode(mode),
});
/** 多范围选中的范围（`cid/*` 整集群 / `cid/ns` 具体名称空间）。 */
const scopes = computed<string[]>({
  get: () => scopeStore.treeScopesOf(namespaced.value),
  set: (next) => scopeStore.setTreeScopes(namespaced.value, next),
});
/** 单范围的集群。 */
const singleCluster = computed<string>({
  get: () => scopeStore.singleNodeClusterLevel,
  set: (clusterId) => {
    scopeStore.singleNodeClusterLevel = clusterId;
  },
});
/** 单范围名称空间（'*' = 全部）。多范围模式下不参与查询。 */
const namespace = computed<string>({
  get: () => scopeStore.singleNodeNamespaceLevel || '*',
  set: (ns) => {
    scopeStore.singleNodeNamespaceLevel = ns || '*';
  },
});
/** 名称空间下拉候选（随单范围集群变化）。 */
const namespaceOptions = ref<string[]>([]);
/** 每个集群的名称空间（范围树预载后回填，「新增」落点与收窄文案都用它）。 */
const nsByCluster = ref<Record<string, string[]>>({});
/**
 * 收窄提示（上游 narrowed）：多范围切单范围且原范围 > 1 项时出现，
 * 用户手动改下拉后自动消失（上游同款 watch）。
 */
const narrowed = ref<null | {
  clusterId: string;
  count: number;
  label: string;
  namespace: string;
}>(null);
/** 展开 = 按集群分组视图（原版工具条的「展开」）。 */
const grouped = ref(false);
/** 分组视图的每集群同步状态（cache-status）。 */
const cacheStatusItems = ref<CacheStatusItem[]>([]);
/** cache-status 顶层的同步方式（watch / polling / none）。 */
const cacheSyncType = ref('');
/** 轮询间隔（分钟，type=polling 时用）。 */
const cachePollingMinutes = ref(0);
/** 表格勾选数（批量按钮可用性）。 */
const selectedCount = ref(0);
/** YAML 查看弹窗。 */
const yamlVisible = ref(false);
const yamlText = ref('');
/** 批量操作正在执行。 */
const batchRunning = ref(false);

/**
 * 存活状态筛选：alive = 存活对象（默认），dead = 缓存里**已被 K8s 删除**的对象。
 *
 * 后端按它切表（biz/service/cluster_cache_list.go:44-47：dead ⇒ 查
 * kb_cluster_sync_data_deleted）⇒ 只有两态，没有「全部」。
 * 上游 index-DDJmL92w.js 的 aliveType 列/筛选也是这个语义。
 */
const aliveType = ref<'alive' | 'dead'>('alive');
/** 「失效时间」区间（原版 DeleteTimePicker 的 deleteTime：[start, end]）。 */
const deleteTimeRange = ref<string[]>([]);
/** 事件类型（原版 events 页的类型列 select ⇒ 请求参数 column1）。 */
const eventType = ref<string>('');
/** CRD 打印列原始数据（crd-printer-columns 的返回）。 */
const crdColumns = ref<CrdPrinterColumn[]>([]);
/** 是否显示 priority > 0 的打印列（上游「完整列 / 精简列」开关）。 */
const wideColumns = ref(false);
/** 后端权威的 kind 信息（命名空间级兜底 / API 参考版本 / 删除路径）。 */
const resolvedKind = ref<ClusterKindInfo | null>(null);
/**
 * kind 询问是否**已落定**。
 *
 * 区分「还没问过」（resolvedKind 为空 = 未知，可以用菜单口径当乐观初值）与
 * 「问过、集群里没有这个资源」（resolvedKind 为空 = 确定不存在，按原版落到
 * 集群级）—— 差异 E 的判据，见 namespaced 的注释。
 */
const kindSettled = ref(false);
/** 正在删除的行（防重复点击）。 */
const deleting = ref('');

/**
 * 「批量打标签」弹窗（**节点页**工具条：删除 / 批量打标签 / 导出 CSV）。
 *
 * 43 原版实测（2026-12-10，全新会话）：nodes 工具条确实有该项（batchLabel=true）。
 * 该入口曾在 b59b15e 被移除，本轮按 43 原版证据恢复。
 */
const batchLabelVisible = ref(false);
/** 输入框内容（每行 键=值）。 */
const batchLabelText = ref('');
/** 提交中。 */
const batchLabelRunning = ref(false);

/** 该资源是否支持「批量打标签」（原版只有节点页有）。 */
const canBatchLabel = computed(() => ctx.value.resource === 'nodes');

/** 打开弹窗（清空上一次输入）。 */
function openBatchLabel() {
  if (selectedCount.value === 0) {
    ElMessage.warning('请先选择要打标签的节点');
    return;
  }
  batchLabelText.value = '';
  batchLabelVisible.value = true;
}

/** 提交：对每个勾选节点 PATCH metadata.labels（合并语义）。 */
async function submitBatchLabel() {
  const { errors, labels } = parseLabelLines(batchLabelText.value);
  if (errors.length > 0) {
    ElMessage.error(`以下行格式不对（要 键=值）：${errors.join('、')}`);
    return;
  }
  if (Object.keys(labels).length === 0) {
    ElMessage.warning('请至少输入一个 键=值');
    return;
  }
  const rows = pickedRows();
  batchLabelVisible.value = false;
  batchLabelRunning.value = true;
  let ok = 0;
  const failed: string[] = [];
  for (const row of rows) {
    const clusterId =
      String(row?.__clusterId ?? '') ||
      ctx.value.clusterId ||
      clusterStore.currentId;
    try {
      await k8sPatchPath(
        clusterId,
        labelPatchPath(collectionPathOf(row), String(row?.name ?? '')),
        labelPatchBody(labels),
      );
      ok += 1;
    } catch {
      failed.push(String(row?.name ?? ''));
    }
  }
  batchLabelRunning.value = false;
  reportBatch(ok, failed, '打标签');
  await loadItems(true);
}

/** 导出 CSV 弹窗（对齐上游 v4.3.7.1 的 ExportCsvDialog）。 */
const exportVisible = ref(false);
/** 已选行的行对象（原版「已选」档前端拼 CSV 时取值用）。 */
const selectedExportRows = ref<Record<string, any>[]>([]);

/**
 * 打开导出对话框：此刻取一次已选行（vxe 状态非响应式）。
 *
 * · `selectedRowIds`：表格行上的缓存行 id 是 __cacheId（= clusterId/uid，
 *   与服务端导出的行 id 同形）⇒ 服务端档用；
 * · `selectedExportRows`：**行对象**，原版「已选」档是**前端拼** CSV，
 *   取值要从行对象上按原始 prop 路径取 ⇒ 前端拼档用。
 */
function openExport() {
  const picked = pickedRows();
  selectedRowIds.value = picked
    .map((r: any) => String(r?.__cacheId ?? r?.id ?? ''))
    .filter(Boolean);
  selectedExportRows.value = picked;
  exportVisible.value = true;
}
/** 标签筛选（kubectl -l 语法），由 LabelKeyFilter 上抛。 */
const labelSelector = ref('');

/**
 * 节点页「添加筛选」的条件（原版 FilterBar-CBAJqDzA.js）。
 *
 * 原版是**服务端**筛选（把条件塞进列表接口 query）；复刻的通用资源页是客户端分页
 * ⇒ 这里按同一套语义做**客户端**匹配（可见结果一致）。
 */
const filterConditions = ref<FilterConditions>(emptyFilterConditions());
/** 筛选后的行数 / 筛选前的行数（筛选条右侧的计数文案）。 */
const filteredRowCount = ref(0);
const unfilteredRowCount = ref(0);
/** Service 行「访问」代理对话框（原版行级 el-popover 选端口后打开）。 */
const proxyVisible = ref(false);
const proxyPort = ref(0);
const proxyRow = ref<any>(null);

/** 路由 ⇒ 资源定位（族 A / 族 B 通用）。 */
const ctx = computed(() => resolveResourceContext(route));

/** 路由 pattern（族 B 的路径参数在 pattern 里是占位符）。 */
const routePattern = computed(() => routePatternOf(route));

/**
 * 当前路径对应的菜单节点（取标题、auth.scopeType、创建开关）。
 *
 * ⚠️ 后端菜单里同一 path 可能同时是「分组」与「页面」（例：/k8s/api/nodes 既是
 *    「节点与运行时」分组的键，又是节点资源页本身；menu-adapter 在**路由**层已做
 *    同路径归并，但这里是查原始菜单树 ⇒ 会先撞上分组节点）。
 *    分组节点的 meta 没有 canCreateFromForm / canCreateFromYaml / auth.scopeType
 *    ⇒ 早前 nodes 页因此多出一个「新增」按钮（实测原版没有）。
 * ⇒ 取「带 component 的页面节点」优先，找不到才退回分组节点。
 */
const currentMenuNode = computed(() => {
  const pattern = routePattern.value;
  let page: any = null;
  let group: any = null;
  const walk = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      if (page) return;
      if (n.path === pattern) {
        if (n.component) {
          page = n;
          return;
        }
        if (!group) group = n;
      }
      walk(n.children ?? []);
    }
  };
  walk(menuStore.menus ?? []);
  return page ?? group;
});

/**
 * 该资源是否命名空间级（决定 cluster-cache 的 namespaced 参数）。
 *
 * 取值优先级（2026-12-05 用原版逐页实测校正，差异 E）：
 *   ① 定制资源路由：以 CRD 的 spec.scope 为准；
 *   ② `resource-name-to-kind` 的 namespaced —— **集群里的真相**（后端 discovery
 *      得来，命名空间级与否本来就由集群说话）；
 *   ③ 问过且集群里没有这个资源 ⇒ **集群级**（原版实测口径：podschedulingreadiness
 *      在 prod-home 不存在，原版发 `namespaced=false`）；
 *   ④ 还没问过 ⇒ 菜单 `auth.scopeType` 当乐观初值，避免首屏列集闪一下；
 *   ⑤ 都没有 ⇒ 看路由里有没有 namespace。
 *
 * ⚠️ 菜单 `auth.scopeType` **不是**原版的真相源：原版 login-menu 里
 *    `/k8s/resource.k8s.io/podschedulingreadiness` 的 auth 同样是
 *    `scopeType: namespace`（与本仓后端一致），但原版列表请求发
 *    `namespaced=false`。此前把它排在第一位，才让这一个页面与上游分叉。
 */
const namespaced = computed(() =>
  resolveNamespaced({
    crScope: crScope.value,
    isCrRoute: isCrRoute.value,
    kindNamespaced: resolvedKind.value?.namespaced ?? null,
    kindSettled: kindSettled.value,
    menuScopeType: currentMenuNode.value?.auth?.scopeType,
    // 原版对个别资源写死了「命名空间级」列集 ⇒ 传入 apiGroup/resource 供特例表判定
    resourceKey: `${ctx.value.apiGroup ?? ''}/${ctx.value.resource ?? ''}`,
    routeNamespace: ctx.value.namespace,
  }),
);

/**
 * 直连 apiserver 时的名称空间段。
 *
 * 集群级资源（persistentvolumes / storageclasses 等）**不能**带 /namespaces/；
 * 命名空间级资源选「全部」时同样不带（apiserver 支持跨名称空间列出）。
 * 此前直接把 namespace.value（默认 '*'）拼进路径 ⇒ 名称空间段成了 "*" 恒定 404，
 * 于是缓存里没有的资源（持久卷/存储类/限制范围/资源配额）永远空表。
 */
const directNamespace = computed(() => {
  if (!namespaced.value) return undefined;
  const ns = namespace.value === '*' ? '' : namespace.value.trim();
  return ns || undefined;
});

/** 是否走 /k8s/cr/<group>/<plural> 这条「定制资源」路由。 */
const isCrRoute = computed(() =>
  String(route.path ?? '').startsWith('/k8s/cr/'),
);

/**
 * 该资源是否按 CRD 实例渲染（⇒ 用后端打印列、默认列集）。
 *
 * ⚠️ 判据是**路由族**优先：同一资源在 /k8s/<group>/<plural> 与 /k8s/cr/<group>/<plural>
 *    两处列集不同（原版实测 httproutes：前者 主机名/父引用/规则数，后者 Hostnames）。
 */
const isCustomResource = computed(
  () => isCrRoute.value || !Object.hasOwn(RESOURCE_COLUMNS, ctx.value.resource),
);

/** CRD 的 spec.scope（CR 路由下用于决定「名称空间」列与请求口径）。 */
const crScope = ref<'' | 'Cluster' | 'Namespaced'>('');

/** 「完整列 / 精简列」开关是否可用（有打印列才显示）。 */
const showWideToggle = computed(() => crdColumns.value.length > 0);

/** 当前生效的打印列定义（列 + 取值路径）。 */
const printerColumnDefs = computed(() =>
  buildPrinterColumns(crdColumns.value, wideColumns.value),
);

/** apiVersion 全形态（'apps/v1' / 'v1'）：优先后端 preferredVersion。 */
const effectiveApiVersion = computed(() =>
  fullApiVersion(resolvedKind.value, ctx.value.apiGroup, ctx.value.version),
);

/** 仅版本号（拼 apiserver 路径用）。 */
const effectiveVersion = computed(() => versionOnly(effectiveApiVersion.value));

/**
 * 工具条「新增」是否显示 —— 数据驱动，不再写死黑名单。
 *
 * 上游判据（objectList 主包）：meta.canCreateFromYaml || meta.canCreateFromForm
 * 才给「新增」（再叠加创建权限）。两个开关都 false 的资源（节点、事件）没有「新增」。
 * 后端菜单 meta 已下发这两项（hasCreatePage ⇒ canCreateFromForm；canCreateFromYaml 默认 true）。
 */
const canCreate = computed(() => {
  const meta: any = currentMenuNode.value?.meta;
  if (!meta) return false;
  if (meta.canCreateFromForm === true) return true;
  return meta.canCreateFromYaml !== false;
});

/**
 * 「名称」单元格是否可点（原版判据）。
 *
 * 取证基准（原版前端产物）：
 *   · 列表壳 index-BQlyqNJs.js（K8sObjectList）：
 *       name: I(d=>[k(Va,{name:...,deleting:...,link:Pt(d.row),onOpen:...})])
 *     ⇒ 名称始终用 K8sObjectName 渲染，**是否可点由 link 决定**；
 *   · Pt 逐字：
 *       const Pt=e=>!!b.meta.hasDetailsPage&&se({..._e,authCluster:e.clusterId,authNamespace:e.data.metadata.namespace,authVerb:"get"})
 *     ⇒ **只有「该资源有详情页」时名称才是链接**（再叠加 get 权限）。
 *
 * 实测（2026-12-12 现网两侧 login-menu 对账）：
 *   · /k8s/api/events → meta.hasDetailsPage = **false**（两侧一致）
 *   · /k8s/apiextensions.k8s.io/customresourcedefinitions → **false**
 *   · /k8s/api/nodes → true
 * ⇒ 事件 / CRD 的名称在原版是**纯文本**（r10 对拍里两页 cellLink 差异的真实来源），
 *   复制侧此前无条件可点 ⇒ 与原版相反。
 *
 * 注：原版还叠加了 get 权限判定（se(...)），复制侧前端不做权限判定
 * （权限在后端拦截）；当前测试账号是 admin（全权限）⇒ 两侧渲染一致。
 */
const nameLinkEnabled = computed(
  () => currentMenuNode.value?.meta?.hasDetailsPage === true,
);
/** 「新增」弹窗（原版 create 弹窗）。 */
const createDialogRef = ref<any>(null);
/** 左侧范围树（用于把焦点送到过滤框，见 openScopePanel）。 */
const scopeTreeRef = ref<any>(null);

/**
 * 高级筛选表单**默认展开**。
 *
 * ⚠️ 这里此前写的是「原版 .table-search display:none，默认收起」——**那条取证是错的**。
 * 2026-12-07 用干净会话（localStorage/sessionStorage 全清）实测活体原版（:30895，`/k8s/api/pods`）：
 *   · `.table-search` 的 computed display = **block**、可见；
 *   · 表单标签「名称」「创建时间」可见；
 *   · 「查询 / 重置 / 展开」三个按钮在 `.table-search form > div > div.operation` 里，**常驻可见**。
 * 复刻此前默认折叠 ⇒ 这三颗按钮跟着藏起来，「查询/重置」在原版 170 个页面上都在、复刻全缺
 * （全量语义对拍里表现为 toolbar 差 170 页）。
 */
const filterOpen = ref(true);

/** 是否节点资源（节点汇总条 + 标签键补全只对 nodes 生效）。 */
const isNodeResource = computed(
  () => ctx.value.apiGroup === '' && ctx.value.resource === 'nodes',
);

/** 导出用的筛选条件（与列表请求同名同义）。 */
const exportFilters = computed(() => ({
  labelSelector: labelSelector.value || undefined,
  name: keyword.value.trim() || undefined,
}));

/**
 * 导出范围 —— 与列表同口径（上游 be() / getExportRequest）：
 * 单范围给 `cid/ns`，整集群给 `cid/*`；多范围给勾选列表；空范围给空数组。
 */
const exportScopes = computed(() => {
  if (scopeMode.value === 'search') {
    const cid = singleCluster.value.trim();
    if (!cid) return [];
    const ns = namespace.value.trim();
    return !ns || ns === '*' ? [`${cid}/*`] : [`${cid}/${ns}`];
  }
  return normalizeScopes(scopes.value);
});

/** 资源中文名（菜单节点标题，如「配置字典」）⇒ 「新增配置字典」。 */
const resourceTitle = computed(() => {
  const title = currentMenuNode.value?.meta?.title;
  if (title && !/^K8s/i.test(String(title))) return String(title);
  return ctx.value.resource;
});

/**
 * 页头标题图标（原版 .kb-page-title-icon，来自菜单 svgicon）。
 *
 * 菜单 meta.svgicon 与打包的 kb-*.svg 一一对应（原版 sprite id 去掉 icon- 前缀），
 * 节点/名称空间回落用原版同源 symbol，避免菜单未就绪时标题缺图标。
 */
const resourceTitleIcon = computed(() => {
  const svgicon = (currentMenuNode.value?.meta as any)?.svgicon;
  if (svgicon) return `svg:kb-${svgicon}`;
  if (ctx.value.resource === 'nodes') return 'svg:kb-nodes';
  if (ctx.value.resource === 'namespaces') return 'svg:kb-ns';
  return undefined;
});

/** 复制当前页面链接（原版页头分享按钮；HTTP 环境回退 execCommand）。 */
async function copyPageLink() {
  const url = window.location.href;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.append(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      textarea.remove();
      if (!ok) throw new Error('copy failed');
    }
    ElMessage.success('已复制当前页面链接');
  } catch {
    ElMessage.warning('复制失败，请手动复制地址栏链接');
  }
}

/** 「API 参考」链接（族 A 的 version 取路由版本，缺省 v1）。 */
const apiRefLink = computed(() =>
  apiRefUrl(effectiveApiVersion.value, ctx.value.resource),
);

/*
 * ⚠️ 展开列相关的两个常量必须声明在 buildColumns / gridOptions **之前**：
 *    gridOptions 初始化时就会调用 buildColumns()，而它读 expandable
 *    ⇒ 若这两个声明在后面，生产构建下会抛
 *    「Cannot access '<minified>' before initialization」（TDZ，实测 HPA 页整页报错）。
 */
/**
 * 原版带「展开当前行」列的资源页（25 类）。
 *
 * · 19 类在 20 环境有数据行、探针采到了展开按钮（2026-12-09 对拍：行内展开 19/57）；
 * · 另 6 类在原版 dist 里同样声明了 `{type:"expand",width:48,fixed:"left"}`
 *   （persistentvolumes / namespaces / storageclasses / ingressclasses /
 *   clusterroles / clusterrolebindings），只是 20 环境里没有数据行、探针采不到
 *   展开按钮 —— 一并纳入，避免下一轮对拍再冒出 6 页差异。
 *
 * ⚠️ 用资源名而不是 `apiGroup/resource`：这 25 个名字在 K8s 内置资源里不重名；
 *   CR 路由（/k8s/cr/...）一律不给展开列 —— 原版的展开列是按内置页面 chunk 声明的。
 */
const EXPANDABLE_RESOURCES = new Set([
  'clusterrolebindings',
  'clusterroles',
  'configmaps',
  'cronjobs',
  'customresourcedefinitions',
  'daemonsets',
  'deployments',
  'events',
  'horizontalpodautoscalers',
  'ingressclasses',
  'ingresses',
  'jobs',
  'namespaces',
  'networkpolicies',
  'nodes',
  'persistentvolumeclaims',
  // 以下 6 类原版同样有展开列（20 环境无数据行）
  'persistentvolumes',
  'pods',
  'rolebindings',
  'roles',
  'secrets',
  'serviceaccounts',
  'services',
  'statefulsets',
  'storageclasses',
]);

/** 该页是否有「展开当前行」列。 */
const expandable = computed(
  () => !isCrRoute.value && EXPANDABLE_RESOURCES.has(ctx.value.resource),
);

/**
 * 行内动作的「紧凑形态」—— 对齐原版 `.kb-op-actions--compact`（原版 dist 的 CSS）：
 *
 *   .kb-op-actions--compact            { gap: var(--kb-space-1) }   // 4px
 *   .kb-op-actions--compact .el-button  { padding-inline: var(--kb-space-1); font-size: 0 }
 *   .kb-op-actions--compact .el-button+.el-button { margin-left: 0 }
 *   .kb-op-actions--compact .el-button .el-icon  { font-size: var(--kb-font-size-base) }
 *
 * 即：紧凑时退化成**纯图标**按钮（文字 font-size:0 不可见、只留图标），间距改成 4px。
 *
 * ⚠️ 触发条件（20 环境对原版做二分实测，2026-12-09）：
 *    视口宽 1200 / 1600 / 1640…1910 ⇒ 紧凑（按钮 30px）；
 *    视口宽 1920 / 2560      ⇒ 不紧凑（按钮 107px）。
 *    ⇒ 断点是 **1920**（典型全高清断点），且与侧栏折叠无关（折叠侧栏不改变状态）。
 *    这也让**中文界面**与原版一致：原版紧凑态是宽度触发，不是文案长短触发
 *    （中文下原版 pods 的按钮同样只有 30px）。
 *
 * 判定：视口宽 < 1920 ⇒ 紧凑；另加一条自研兜底「正常内容宽放不下 ⇒ 紧凑」。
 * ⚠️ 测「正常形态」的宽度要缓存（紧凑态下量到的是图标宽度，会自我误判）⇒
 *    只在非紧凑态时更新缓存。
 */

/** 原版实测的紧凑态视口宽断点（1910 紧凑 / 1920 不紧凑）。 */
const COMPACT_MAX_VIEWPORT_WIDTH = 1920;
/** 正常形态下的内容宽缓存（紧凑态下量不到 ⇒ 用缓存避免抖动）。 */
let actionNormalWidth = 0;

/**
 * 当前是否处于紧凑形态。
 *
 * 初值按原版断点直接给（视口 < 1920 ⇒ 紧凑）—— 否则首屏会先渲染成文字态再跳变。
 */
const actionCompact = ref(
  typeof window !== 'undefined' && window.innerWidth < 1920,
);

/**
/**
 * 操作列宽 —— 逐字复刻原版 dist 的 columnBudget chunk 里的 D() 算法：
 *
 *   D({ contentWidth, fallbackWidth, hardMaxWidth, minWidth: 96, cellPadding: 24, slack: 12 })
 *     ⇒ contentWidth <= 0  => fallbackWidth（240）
 *     ⇒ min(max(ceil(contentWidth) + 24 + 12, 96), max(hardMaxWidth, 96))
 *
 * contentWidth 由原版同款测量得出：取所有 .kb-op-actions 组里
 * 「子元素宽度之和 + 相邻最大水平间距 ×(n-1)」的最大值（原版 dist 的 Q()）。
 *
 * ⚠️ 原版这个测量量的是**已被列宽挤压后**的按钮宽度，所以原版 pods 页三个按钮
 *    只剩 30px、间距被压到 4px；复刻动作是文本链接（不会被挤压）⇒ 复刻的
 *    contentWidth 更大、列宽更宽、间距恒为 12px。这属原版挤压的副作用，
 *    复刻不复制该缺陷。
 */
const ACTION_COL_MIN = 96;
const ACTION_CELL_PADDING = 24;
const ACTION_SLACK = 12;

/**
 * 原版列宽预算（dist `columnBudget` chunk 的 `d()` + `D()`）：
 *
 *   非宽屏（视口 < 1920）：fallback = hardMax = **202**
 *   宽屏（视口 >= 1920）：fallback = 240（`operationColumnWidth` 默认）、hardMax = 480
 *
 * 20 环境实测（原版 pods，1600 视口）：操作列 = 202；1920 视口（重测后）= 297
 * ⇒ 与该模型一致（297 = 正常形态内容 261 + 24 + 12，未触 hardMax 480）。
 */
function actionColLimits(): { fallback: number; max: number } {
  const wide = typeof window !== 'undefined' && window.innerWidth >= 1920;
  return wide ? { fallback: 240, max: 480 } : { fallback: 202, max: 202 };
}

/** 操作列宽（响应式；测量后写回）。 */
const actionColumnWidth = ref(actionColLimits().fallback);

/** 按原版 D() 算列宽。 */
function computeActionColumnWidth(contentWidth: number): number {
  const { fallback, max } = actionColLimits();
  if (!Number.isFinite(contentWidth) || contentWidth <= 0) {
    return fallback;
  }
  const want = Math.ceil(contentWidth) + ACTION_CELL_PADDING + ACTION_SLACK;
  return Math.min(
    Math.max(want, ACTION_COL_MIN),
    Math.max(max, ACTION_COL_MIN),
  );
}

/**
 * 按原版 Q() 测量动作内容宽（DOM 量 ⇒ 只能在渲染后调）。
 *
 * ⚠️ 紧凑形态下量到的是**图标宽度**（文字 font-size:0）⇒ 会自我误判成「放得下」。
 *    所以只在非紧凑态时把结果写进缓存（actionNormalWidth），判定一律用缓存。
 */
function measureActionContentWidth(): number {
  const root = document.querySelector('.kb-list');
  if (!root) return 0;
  const groups = [...root.querySelectorAll('.kb-op-actions')];
  /*
   * 必须量**正常形态**的宽度：紧凑态下按钮是 font-size:0 的纯图标（每钮约 26px），
   * 量出来会让操作列越算越窄（复刻此前 122 对原版 202 就是这么来的）。
   * 原版量的也是正常形态：1600 视口下操作列 202 = 正常内容 179 + 24 + 12，
   * 再被非宽屏 hardMax 202 夹住。
   * 做法：量之前同步摘掉紧凑类、量完立刻装回去（同步执行，Vue 不会在这中间重渲染）。
   */
  const stripped: Element[] = [];
  for (const g of groups) {
    if (g.classList.contains('kb-op-actions--compact')) {
      g.classList.remove('kb-op-actions--compact');
      stripped.push(g);
    }
  }
  let max = 0;
  try {
    for (const group of groups) {
      const boxes = [...group.children]
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.width > 0);
      if (boxes.length === 0) continue;
      let gap = 0;
      for (let i = 1; i < boxes.length; i++) {
        const prev = boxes[i - 1];
        const cur = boxes[i];
        if (!prev || !cur) continue;
        if (cur.left >= prev.right - 0.5) {
          gap = Math.max(gap, cur.left - prev.right);
        }
      }
      const total =
        boxes.reduce((sum, r) => sum + r.width, 0) + gap * (boxes.length - 1);
      if (total > max) max = total;
    }
  } finally {
    for (const g of stripped) g.classList.add('kb-op-actions--compact');
  }
  if (max > 0) actionNormalWidth = max;
  return max;
}

/** 测量动作内容宽 → 更新操作列宽（列宽变了要重建列）。 */
let actionWidthTimer: ReturnType<typeof setTimeout> | undefined;
/*
 * 是否已经历过窗口尺寸变化。
 *
 * ⚠️ 原版的测量（Q()）只挂在 ResizeObserver / 宽度 watch 上，**首次加载量不到内容**
 *    （be=0）⇒ 直接走 fallback（非宽屏 202）。20 环境实测佐证：pods 与 configmaps
 *    首次加载的操作列都是 202，而两页的按钮数不同（3 vs 2）—— 若按内容算不可能同值。
 *    复刻此前在数据加载后就测量（量到紧凑态 78 ⇒ 列宽 114、名称列被撑到 253），
 *    与原版不符 ⇒ 改成「只有窗口尺寸变化后才按内容算」。
 */
let actionColumnResized = false;

function syncActionColumnWidth() {
  if (actionWidthTimer) clearTimeout(actionWidthTimer);
  actionWidthTimer = setTimeout(() => {
    // ① 先定形态：视口宽 < 1920（原版实测断点）⇒ 紧凑形态；
    //    另加兜底：正常形态的内容宽放不下 ⇒ 也切紧凑。
    //    ⚠️ 紧凑态量到的是**图标宽度** ⇒ 正常宽度必须缓存，否则会自我误判成「放得下」。
    const normal = actionNormalWidth || measureActionContentWidth();
    const compact =
      window.innerWidth < COMPACT_MAX_VIEWPORT_WIDTH ||
      normal > actionColumnWidth.value - 8;
    if (!actionColumnResized) {
      // 未经历尺寸变化 ⇒ 与原版一样用 fallback（非宽屏 202 / 宽屏 240）。
      const fb = actionColLimits().fallback;
      if (fb !== actionColumnWidth.value) {
        actionColumnWidth.value = fb;
        gridApi.setGridOptions({ columns: buildColumns() });
        void nextTick(() => patchVxeA11y(document.querySelector('.kb-list')));
      }
      return;
    }
    if (compact !== actionCompact.value) {
      actionCompact.value = compact;
      // 回到正常态时清缓存（下次重新量正常宽度）；进紧凑态时保留缓存。
      if (!compact) actionNormalWidth = 0;
      void nextTick(() => applyActionColumnWidth());
      return;
    }
    applyActionColumnWidth();
  }, 120);
}

/** 按当前形态算列宽并写回（列宽变了要重建列）。 */
function applyActionColumnWidth() {
  // 列宽按**当前形态**的实测内容宽算（原版同一口径：紧凑态按图标宽算 ⇒ 列更窄）。
  const width = computeActionColumnWidth(measureActionContentWidth());
  if (width === actionColumnWidth.value) return;
  actionColumnWidth.value = width;
  // 列宽是列定义的一部分 ⇒ 要重建列（vxe 不支持原地改 width）。
  gridApi.setGridOptions({ columns: buildColumns() });
  void nextTick(() => patchVxeA11y(document.querySelector('.kb-list')));
}
/**
 * 列定义 = 逐资源列 +（已删除态）删除时间 + CRD 打印列 + 操作列。
 *
 * CRD 打印列只在「未登记资源」上出现（见 isCustomResource + loadPrinterColumns）。
 */
/**
 * 自适应可选列的可见集合（字段名）。
 *
 * 原版（dist 的 useAdaptiveColumns chunk）：资源专属列默认 isShow:false，
 * 运行时用 ResizeObserver 量表格内容宽，再按**列宽预算**决定是否显示。
 * 复刻此前没有这套判定 ⇒ 原版 1920 宽下出现的列（镜像 / 策略 / 操作范围）
 * 复刻恒不出现（2026-12-13 全量对拍实测到的 6 页新增结构差里有 5 页是这个根因）。
 *
 * 判定规则见 columnBudget.ts（逐字照抄原版 columnBudget chunk）。
 */
const adaptiveVisible = ref<Set<string>>(new Set());

/** 表格内容宽（复刻 vxe-table 宽 = 原版 .el-table .el-scrollbar__wrap 宽）。 */
function measureTableWidth(): number {
  const el = document.querySelector('.vxe-table');
  return el ? el.clientWidth : 0;
}

/**
 * 重算自适应可选列的可见集合；集合变了才重建列（返回是否变了）。
 *
 * 原版实测校准（2026-12-13 活体）：1920 ⇒ 表格内容宽 1397（deployments 出「镜像」、
 * statefulsets/daemonsets 出「策略」、rbac roles 出「操作范围」）；
 * 1600 ⇒ 1077、1280 ⇒ 757 ⇒ 可选列**全部不出现**。复刻表格宽与原版逐档一致
 * （1397 / 1077 / 757）⇒ 同一套预算判定在复刻侧得到同样结果。
 */
function syncAdaptiveColumns(): boolean {
  const profile = adaptiveProfileOf(ctx.value.resource);
  if (!profile) {
    if (adaptiveVisible.value.size === 0) return false;
    adaptiveVisible.value = new Set();
    return true;
  }
  const available = measureTableWidth();
  if (available < 1) return false;
  const base = baseMinWidth({
    namespaced: namespaced.value,
    isWide: window.innerWidth >= WIDE_VIEWPORT,
    operationColumnWidth: profile.operationColumnWidth,
    ownWidth: profile.ownWidth,
  });
  const picked = pickOptional(available, base, profile.optional);
  const next = new Set(picked);
  const cur = adaptiveVisible.value;
  if (next.size === cur.size && [...next].every((f) => cur.has(f)))
    return false;
  adaptiveVisible.value = next;
  return true;
}

/** 测量 + 应用（列集变了要重建）。 */
function applyAdaptiveColumns() {
  if (!syncAdaptiveColumns()) return;
  gridApi.setGridOptions({ columns: buildColumns() });
}

/** 表格尺寸变化 ⇒ 重算（原版用 ResizeObserver 观察表格容器）。 */
let adaptiveObserver: ResizeObserver | undefined;
function observeAdaptiveColumns() {
  if (typeof ResizeObserver === 'undefined') return;
  const el = document.querySelector('.vxe-table');
  if (!el) return;
  adaptiveObserver?.disconnect();
  adaptiveObserver = new ResizeObserver(() => {
    void nextTick(() => applyAdaptiveColumns());
  });
  adaptiveObserver.observe(el);
}

/**
 * 列设置：被隐藏的列（原版 ProTable 的 columnsStateMap；这里按资源记在内存里）。
 *
 * ⚠️ 原版节点页工具条有 4 个圆形图标按钮（刷新 / 列设置 / 筛选 / 分组），
 *    其中第 3 个打开「列设置」抽屉；复刻此前只有 3 个、缺列设置入口
 *    （43 实测：orig 4 个圆钮、index=2 → 列设置抽屉 visible）。
 */
const hiddenColumns = ref<string[]>([]);
/** 列设置抽屉是否打开。 */
const columnDrawerOpen = ref(false);
/** 抽屉里勾选的列（字段名）。 */
const drawerChecked = ref<string[]>([]);
/** 列设置里「不可关」的列类型（勾选 / 展开 / 操作）。 */
const FIXED_COLUMN_TYPES = new Set(['checkbox', 'expand']);

/** 对外列集 = 原始列集 − 列设置里被隐藏的列（勾选 / 展开 / 操作列不受影响）。 */
function buildColumns() {
  const cols = buildColumnsRaw();
  const hidden = hiddenColumns.value;
  const adaptive = adaptiveVisible.value;
  return cols.filter((c) => {
    if (FIXED_COLUMN_TYPES.has(String(c.type ?? ''))) return true;
    const field = String(c.field ?? '');
    if (
      !field ||
      field === '__check' ||
      field === 'action' ||
      field === 'operation'
    ) {
      return true;
    }
    // 自适应可选列（原版 isShow 由列宽预算实时改写）：只有被预算选中的才可见。
    // ⚠️ 用户在「列设置」里手动关掉它时也保持隐藏（原版下一次 resize 会改回，
    //    这里以用户显式操作为准，避免列「自己长回来」）。
    if (c.optional) return adaptive.has(field) && !hidden.includes(field);
    return !hidden.includes(field);
  });
}

/** 列设置里可勾选的列（去掉勾选 / 展开 / 操作列）。 */
const columnOptions = computed(() =>
  buildColumnsRaw()
    .filter((c) => {
      const type = String(c.type ?? '');
      const field = String(c.field ?? '');
      return (
        !FIXED_COLUMN_TYPES.has(type) &&
        Boolean(field) &&
        field !== '__check' &&
        // 操作列恒在（原版列设置里不可关闭）
        field !== 'action' &&
        field !== 'operation' &&
        Boolean(c.title)
      );
    })
    .map((c) => ({ field: String(c.field), label: String(c.title) })),
);

/** 打开列设置：把当前可见列灌进勾选态。 */
function openColumnDrawer() {
  const hidden = hiddenColumns.value;
  drawerChecked.value = columnOptions.value
    .filter((o) => !hidden.includes(o.field))
    .map((o) => o.field);
  columnDrawerOpen.value = true;
}

/** 应用列设置：未勾选的列进 hiddenColumns，再重建列集。 */
function applyColumnDrawer() {
  const checked = new Set(drawerChecked.value);
  hiddenColumns.value = columnOptions.value
    .filter((o) => !checked.has(o.field))
    .map((o) => o.field);
  columnDrawerOpen.value = false;
  gridApi.setGridOptions({ columns: buildColumns() });
}

/** 清空勾选（原版抽屉的「清空」）。 */
function clearColumnDrawer() {
  drawerChecked.value = [];
}

/** 原始列集（不做隐藏过滤）。分组视图有自己的一套列，直接返回。 */
function buildColumnsRaw() {
  // 分组视图：列集合完全换掉（对齐原版折叠态的四列）
  if (grouped.value) {
    return [
      {
        align: 'center',
        field: 'clusterName',
        headerAlign: 'center',
        minWidth: 200,
        title: '集群',
      },
      {
        align: 'center',
        field: 'cachedCount',
        headerAlign: 'center',
        title: '已缓存对象数',
        width: 140,
      },
      {
        align: 'center',
        field: 'latestUpdate',
        headerAlign: 'center',
        slots: { default: 'latestUpdate' },
        title: '最近更新',
        width: 200,
      },
      {
        align: 'center',
        field: 'status',
        headerAlign: 'center',
        slots: { default: 'statusTone' },
        title: '状态',
        width: 120,
      },
    ];
  }
  const cols: Record<string, any>[] = [
    // 原版勾选列实测 56（20 环境 1600 视口，pods / configmaps 两页一致）。
    // fixed:left —— vxe 会把 fixed 列提到最前，不加它展开列会跑到勾选列前面
    // （原版列序是 勾选 → 展开 → 名称）。
    {
      align: 'center',
      field: '__check',
      fixed: 'left',
      headerAlign: 'center',
      title: '',
      type: 'checkbox',
      width: 56,
    },
  ];
  // 原版列序：勾选 → 展开 → 名称 …（index-BQlyqNJs.js：`[{type:"selection"},...expand]`，
  // 展开列恒为 {type:"expand",width:48,fixed:"left"}）。
  if (expandable.value) {
    // ⚠️ 不能加 fixed:'left'：vxe 4.24 下它会把展开列迁到固定列区，主表只剩
    //   空占位（htmlLen=0），而固定列区里又没有这一列 ⇒ 展开按钮**哪儿都不渲染**
    //   （实测 42 个 col--expand 单元格全为空、`.vxe-cell--expand` 计数 0）。
    //   列序仍由下面的 `__check`(fixed) 保证：vxe 先把固定列提前，再按声明序。
    cols.push({
      align: 'center',
      headerAlign: 'center',
      slots: { content: 'expand' },
      title: '',
      type: 'expand',
      width: 48,
    });
  }
  // CR 路由：列集用默认（名称/名称空间/创建时间），其余列来自 CRD 打印列
  const sourceColumns = isCrRoute.value
    ? DEFAULT_COLUMNS
    : columnsOf(ctx.value.resource);
  const base: Record<string, any>[] = sourceColumns
    // 集群级资源原版不摆「名称空间」列
    .filter((c) => namespaced.value || c.field !== 'namespace')
    .map((c) => ({
      align: 'center',
      headerAlign: 'center',
      ...c,
      // 名称可点：原版没有「查看」列，详情靠点名称进入。
      ...(c.field === 'name' ? { slots: { default: 'nameLink' } } : {}),
      // HPA「Reference」可点：原版是 is-link 按钮，点后进被伸缩对象详情。
      ...(c.field === 'reference'
        ? { slots: { default: 'referenceLink' } }
        : {}),
      // 原版只有「创建时间」列可排（其余列无排序按钮），走服务端排序；
      // 且**只有缓存族 UI** 才给这个排序控件 —— 直连族 24 页实测无该控件
      // （namespaces 例外：force-direct 取数但用缓存族 UI，见 cachedUi）。
      ...(c.field === 'createdAt' && cachedUi.value ? { sortable: true } : {}),
    }));
  // 原版列表的「集群」列排在名称之后（缓存可能来自多个集群）
  base.splice(Math.min(1, base.length), 0, {
    align: 'center',
    field: 'clusterName',
    headerAlign: 'center',
    title: '集群',
    // 原版实测 120（20 环境 1600 视口，pods / configmaps 两页一致）。
    width: 120,
  });
  cols.push(...base);
  if (aliveType.value === 'dead') {
    cols.push({
      align: 'center',
      field: 'deleteTime',
      headerAlign: 'center',
      title: '删除时间',
      width: 180,
    });
  }
  // CRD 打印列在原版里排在「创建时间」之前（2026-12-05 逐页对拍实测）。
  const printerCols = printerColumnDefs.value.map((def) => ({
    align: 'center',
    field: def.field,
    headerAlign: 'center',
    title: def.title,
    ...PRINTER_COLUMN_EXTRA,
    ...(def.titleHelp ? { titleHelp: def.titleHelp } : {}),
  }));
  if (printerCols.length > 0) {
    const at = cols.findIndex((c) => c.field === 'createdAt');
    if (at === -1) cols.push(...printerCols);
    else cols.splice(at, 0, ...printerCols);
  }
  cols.push({
    align: 'center',
    field: 'action',
    fixed: 'right',
    headerAlign: 'center',
    slots: { default: 'action' },
    title: '操作',
    // 操作列宽按原版算法动态算（见 computeActionColumnWidth）：不再写死 220。
    width: actionColumnWidth.value,
  });
  return cols;
}

/**
 * 该页是否属于**直连族**（原版 `k8sList`）。
 *
 * 两族行为不同（2026-12-05 逐页实测，见 `listFamily.ts` 抬头）：
 *  - 直连族：空范围不发请求；选中范围后走 `/cluster-cache/direct`（clusterId + limit=100 + 游标）
 *  - 缓存族：默认查全部（空范围也取数），走 `/cluster-cache` 分页
 */
const directList = computed(() =>
  isDirectListPage(ctx.value.apiGroup, ctx.value.resource),
);

/**
 * 「原版 UI 口径 = 缓存族组件」—— 列/筛选等**界面**能力按哪一族给。
 *
 * 与 directList（取数族）只差一个页面：**namespaces**。
 * 原版 namespaces 页 chunk 带 `force-direct`（取数走直连），但它挂的是缓存族组件
 * ⇒ 界面上有「创建时间」筛选与排序控件；其余直连族页面（limitranges / storageclasses /
 * gateway* 等 24 页）两者皆无。
 *
 * 证据：r9 全量对拍（docs/comparison-2026-12-10/evidence/ab-diff-r9.json）——
 * 直连族里只有 namespaces 没有「创建时间」排序差异。
 *
 * ⚠️ 必须声明在 `useVbenVxeGrid`（gridOptions 初始化时就会调 buildColumns()）之前，
 *    否则 buildColumns 读到未初始化的 const ⇒ TDZ ReferenceError ⇒ 整页白屏
 *    （2026-12-10 实测踩过：K8sResourceList runtime error，main 空白）。
 */
const cachedUi = computed(
  () => !directList.value || ctx.value.resource === 'namespaces',
);
const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  // 勾选事件放在顶层（vben 的 VxeGridProps.gridEvents），不在 gridOptions 里
  gridEvents: {
    checkboxAll: () => syncSelection(),
    checkboxChange: () => syncSelection(),
    // 行展开态变化 ⇒ 重打展开按钮的 aria-label（展开当前行 ↔ 收起当前行，差异 C1）。
    // vxe 4.18 的展开态只在父级 span.vxe-table--expanded 的 is--active 上，
    // 数据写完那一次补丁之后必须再补一次，否则文案不会翻转。
    toggleRowExpand: () => {
      void nextTick(() => patchVxeA11y(document.querySelector('.kb-list')));
    },
    // 页面接管 pageChange ⇒ 适配层按「服务端分页」处理（数据就是当前页，total 由页面给）。
    // 服务端排序：vxe 只画箭头，排序本身由后端 orderBy/sortOrder 决定。
    //
    // ⚠️ vxe 的「点表头单元格」触发（sortConfig.trigger:'cell'）**每次都只给 asc**，
    //    不循环 —— 43 实测连点三次仍是 orderBy=creationTime&sortOrder=asc。
    //    原版是 asc → desc → 取消 三态，所以状态机由页面自己维护，
    //    再回写 grid.sort 只为同步箭头。
    sortChange: (params: any) => {
      const field = params?.field ?? params?.property;
      if (field !== 'createdAt' || applyingSort) return;
      // 三态循环 asc → desc → 取消（原版口径）。写成查表而不是嵌套三元：
      // oxfmt 会把嵌套三元压平、eslint 又要求加括号，两边口径打架。
      const nextDir: Record<string, '' | 'asc' | 'desc'> = {
        asc: 'desc',
        desc: '',
      };
      const next = nextDir[sortDir.value] ?? 'asc';
      sortBy.value = next ? 'creationTime' : '';
      sortDir.value = next;
      applyingSort = true;
      const grid: any = (gridApi as any).grid;
      if (next) grid?.sort?.(params.column, next);
      else grid?.clearSort?.();
      applyingSort = false;
      // 箭头高亮 + aria-sort 立即按新状态写一次（不等数据回来，交互无延迟感）。
      void nextTick(() => {
        markSortStates(sortStates(), document.querySelector('.kb-list'));
      });
      pageNum.value = 1;
      void loadItems(true);
    },
    pageChange: (params: any) => {
      const nextPage = Number(params?.currentPage) || 1;
      const nextSize = Number(params?.pageSize) || PAGE_SIZE;
      // ⚠️ 页面每次 applyFilter 都会回写 pagerConfig，vxe 会据此再发一次 pageChange。
      //    页码/页大小**真的变了**才重新取数，否则「选一个范围」会连打 3 份列表请求
      //    （2026-12-05 实测：10 行数据、3 个 /cluster-cache 请求）。
      if (nextPage === pageNum.value && nextSize === pageSize.value) return;
      pageNum.value = nextPage;
      pageSize.value = nextSize;
      void loadItems();
    },
  },
  gridOptions: {
    checkboxConfig: { reserve: true },
    columns: buildColumns(),
    // 行展开（B1）：与 auth 三页 / 集群页同一套 vxe 展开列口径。
    // showIcon 显式写出来（vxe 4.24 的默认值本就 true，这里只是别依赖隐式默认）。
    // ⚠️ 排查记录（2026-12-10）：曾误判「展开列渲染不出按钮」——实际是**选择器写错**：
    //   vxe 4.24 的展开切换按钮是 `.vxe-table--expand-btn`（外层 `.vxe-table--expanded`），
    //   不是 4.18 时代的 `.vxe-cell--expand`，也不是 Element UI 的 `.el-table__expand-icon`。
    //   按正确选择器实测：pods 页 20 个按钮、点击后面板内容与原版**逐字相同**。
    expandConfig: { padding: true, showIcon: true },
    data: [],
    // 原版实测密度（prod-home 探针）：表头 36px / 数据行 32px / 12px
    // （表头高度没有类型化选项，交给 list.css 的 .vxe-header--column 规则）
    height: 'auto',
    keepSource: true,
    rowConfig: { height: 43 },
    // 数据是服务端分页的当前页 ⇒ 排序必须回源，不能只排这一页。
    // trigger:'cell' = 原版行为「点表头任意位置排序」（默认只有右侧小箭头响应）。
    sortConfig: { remote: true, trigger: 'cell' },
    pagerConfig: {
      // 分页器换成 el-pagination（原版是 el-pagination：共 N 条 / N条/页 / 前往页），
      // vxe 自带分页的 DOM 与文案都对不上 ⇒ 关掉，模板里自渲染。
      enabled: false,
      pageSize: PAGE_SIZE,
      // 档位与原版 el-pagination 的下拉逐项一致：10 / 20 / 50 / 100 条每页。
      pageSizes: LIST_PAGE_SIZES,
    },
  },
});

const clusters = computed(() => clusterStore.clusters);

/**
 * 节点页容量汇总条参与汇总的集群 uid（**全集群口径** —— 原版节点页汇总条旁标注
 * 「全集群口径」：20 环境活体 DOM .kb-table-info-group 内可见该文案）。
 * 取不到集群列表时退回当前集群，避免整条不显示。
 */
const capacityClusterIds = computed(() => {
  const ids = (clusters.value ?? [])
    .map((c: any) => String(c?.metadata?.uid ?? c?.uid ?? ''))
    .filter(Boolean);
  const current = String(ctx.value.clusterId || clusterStore.currentId || '');
  return ids.length > 0 ? ids : current ? [current] : [];
});

/**
 * 范围栏/树用的集群候选（id = uid，name = 集群显示名）。
 *
 * `importable` 用于「名称空间预载」的取舍：导入失败的集群（凭据坏掉）连 apiserver
 * 都进不去，预载必然失败 —— 直接不请求（否则每次打开列表页都刷一条 401/403）。
 * 只有**明确失败**才置 false：状态缺失的按可用处理，避免误伤。
 */
const clusterOptions = computed(() =>
  (clusters.value ?? []).map((c: any) => ({
    id: String(c?.metadata?.uid ?? c?.uid ?? ''),
    importable: c?.status?.importStatus !== 'failed',
    name: String(c?.metadata?.name ?? c?.metadata?.uid ?? ''),
    // 健康状态在 status.status（后端口径；healthStatus 为历史兜底）。
    // 失联集群的 namespaces 预载必然 401 ⇒ 不预载（见 scope-prefetch.ts）。
    unhealthy:
      String(c?.status?.status ?? c?.status?.healthStatus ?? '') === 'error',
  })),
);

/**
 * 当前生效的范围参数。
 *
 * ⚠️ 这里**不做**「回落到当前集群」的兜底：上游范围为空时根本不发明细请求
 * （k8sList 的 request-api 第一句就是 `if (!singleNodeClusterLevel) return {list:[],total:0}`），
 * 兜底会让首屏凭空出现行数 —— 这正是此前「原版 0 行 / 复刻 10 行」的根因。
 */
const activeScopeQuery = computed(() =>
  buildScopeQuery({
    clusterId: singleCluster.value,
    mode: scopeMode.value,
    namespace: namespace.value,
    scopes: scopes.value,
  }),
);

/** 是否已选范围：没选 ⇒ 不发列表请求（原版口径，见 scope.ts 抬头）。 */
const scopeReady = computed(() =>
  hasScope({
    clusterId: singleCluster.value,
    mode: scopeMode.value,
    scopes: scopes.value,
  }),
);

/** 范围计数（范围栏的「范围 · N」胶囊）。 */
const scopeCount = computed(() => countScopes(scopes.value));

/** 单范围且没选集群 ⇒ 整块换成「请先选择一个集群」（上游 k8sList 的 Re 分支）。 */
const pickCluster = computed(
  () => scopeMode.value === 'search' && !scopeReady.value,
);

/**
 * 原版只有这 7 页给「异常负载优先显示」开关
 * （dist 里逐页传 show-abnormal-workload-first：pods / deployments / statefulsets /
 * daemonsets / cronjobs / jobs / persistentvolumeclaims）。
 */
const ABNORMAL_FIRST_PAGES = new Set([
  '/persistentvolumeclaims',
  '/pods',
  'apps/daemonsets',
  'apps/deployments',
  'apps/statefulsets',
  'batch/cronjobs',
  'batch/jobs',
]);

/** 该页是否显示「异常负载优先显示」开关（缓存族 + 上面 7 页）。 */
const showAbnormalFirst = computed(
  () =>
    !directList.value &&
    ABNORMAL_FIRST_PAGES.has(
      listPageKey(ctx.value.apiGroup, ctx.value.resource),
    ),
);

/** 表格空态（上游 #empty 插槽的两行文案，逐字）。 */
const tableEmptyTitle = computed(() => `当前范围内没有 ${ctx.value.resource}`);
const TABLE_EMPTY_DESC =
  '当前集群 / 名称空间筛选条件下没有资源。可以切换范围，或先创建对象。';

/**
 * 取数上下文（集群 / 资源 / 关键字 / 范围 / 存活态）。
 * 任何一项变了就回到第 1 页 —— 各处的 loadItems 调用点不必自己重置页码。
 */
const queryKey = computed(() =>
  JSON.stringify([
    ctx.value.clusterId || clusterStore.currentId,
    ctx.value.apiGroup,
    ctx.value.resource,
    keyword.value.trim(),
    aliveType.value,
    deleteTimeRange.value.join(','),
    eventType.value,
    createTime.value,
    timeZone.value,
    abnormalFirst.value,
    scopeReady.value,
    activeScopeQuery.value,
  ]),
);
let lastQueryKey = '';
/** 上次取数的**资源**页键（换资源 ⇒ 筛选折叠态归零，见 loadItems）。 */
let lastPageKey = '';

function clusterNameOf(cid: string): string {
  return (
    clusters.value.find(
      (c: any) => String(c?.metadata?.uid ?? c?.uid ?? '') === cid,
    )?.metadata?.name ?? cid
  );
}

/** 把筛选后的行灌进表格（客户端分页由 vxe 处理）。 */
function applyFilter() {
  const kw = keyword.value.trim();
  // '*' = 全部名称空间（单范围）；多范围的名称空间过滤由后端按
  // clusterIdNamespaces 完成，前端不再重复过滤。
  const ns = namespace.value === '*' ? '' : namespace.value.trim();
  let rows = allRows.value;
  if (ns && scopeMode.value === 'search') {
    rows = rows.filter((r) => String(r.namespace ?? '') === ns);
  }
  if (kw) {
    rows = rows.filter((r) => String(r.name ?? '').includes(kw));
  }
  if (labelSelector.value) {
    // 标签筛选：后端 cluster-cache 列表接口目前还不接 labelSelector，
    // 而导出接口是支持的 ⇒ 这里对缓存行里的标签文本做**客户端**过滤
    // （AND 语义，同 kubectl -l），导出会把同一个 selector 交给服务端。
    const terms = labelSelector.value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    rows = rows.filter((r) => {
      const pairs = new Set(
        String(r.labels ?? '')
          .split(',')
          .map((kv) => kv.trim()),
      );
      return terms.every((t) => pairs.has(t));
    });
  }
  // 节点页「添加筛选」：标签 / 污点 / 状态条件（原版语义，见 nodeFilters.ts）。
  // 计数口径对齐原版：命中数 = 筛选后，未命中总数 = 筛选前（⇒ 计数文案「命中 X / 总 Y」）。
  unfilteredRowCount.value = rows.length;
  if (countConditions(filterConditions.value) > 0) {
    rows = rows.filter((r) =>
      matchesFilterConditions(r.__raw ?? {}, filterConditions.value),
    );
  }
  if (grouped.value) {
    // 分组视图（原版「展开」列的折叠态）：按集群聚合，列也换成
    // 集群 / 已缓存对象数 / 最近更新 / 状态。
    const groupedRows = groupRowsByCluster({
      clusterNameOf,
      rows,
      statusItems: cacheStatusItems.value,
    });
    currentPageRows.value = groupedRows;
    gridApi.setGridOptions({
      columns: buildColumns(),
      data: groupedRows,
      // 分组视图是「每集群一行」的聚合结果 ⇒ 页码回到 1，总数按聚合行数
      pagerConfig: {
        currentPage: 1,
        pageSize: pageSize.value,
        total: groupedRows.length,
      },
    });
    void nextTick(() => patchVxeA11y(document.querySelector('.kb-list')));
    return;
  }
  filteredRowCount.value = rows.length;
  // 导出列推导要用当前页行数据（判断哪些列「取不到值」）⇒ 留一份引用。
  currentPageRows.value = rows;
  // CRD 打印列的取值按 JSONPath 现算（行对象里的原对象在 __raw）
  const defs = printerColumnDefs.value;
  gridApi.setGridOptions({
    // 列随「打印列 / 存活状态」变化 ⇒ 与数据一起设，避免出现有列无值的中间态
    columns: buildColumns(),
    data:
      defs.length > 0
        ? rows.map((r) => fillPrinterCells({ ...r }, defs))
        : rows,
    // 服务端分页：数据就是当前页，总条数由服务端给（分页器据此渲染页数）
    pagerConfig: {
      currentPage: pageNum.value,
      pageSize: pageSize.value,
      total: totalRows.value,
    },
  });
  // 操作列宽按内容实测（原版同款算法）⇒ 数据写完后再量一次。
  syncActionColumnWidth();
  // 列在每次写数据时都重建（buildColumns）⇒ vxe 的排序态（column.order）随之丢失，
  // 表现为「数据已按创建时间排好、但表头箭头不亮、aria-sort 恒 none」。
  // 这里按页面自己的三态（sortBy/sortDir）把 order 回写给 vxe，再补 a11y。
  restoreSortState();
  // 展开按钮 aria-label（差异 C1）+ 表头排序 aria-label（差异 C2）一次补齐
  void nextTick(() => {
    const root = document.querySelector('.kb-list');
    patchVxeA11y(root);
    // 该页是服务端排序 + 每次写数据重建列：vxe 不会点亮排序箭头，
    // 图标推导不出排序态 ⇒ aria-sort 与高亮按页面自己的三态写
    // （原版 EP 也由组件维护该属性）。
    markSortStates(sortStates(), root);
  });
}

/**
 * 当前排序态（供排序控件高亮 + aria-sort 用）。
 *
 * 该页只有「创建时间」可排（原版口径），所以只有一列需要报状态。
 */
function sortStates() {
  return [
    {
      order:
        sortDir.value === 'asc'
          ? ('ascending' as const)
          : sortDir.value === 'desc'
            ? ('descending' as const)
            : ('none' as const),
      title: '创建时间',
    },
  ];
}

/**
 * 把页面的排序三态回写给 vxe（列重建后 order 会丢）。
 *
 * ⚠️ 必须用 `grid.sort({ field, order })` 而不是 `grid.sort(column, order)`：
 *    vxe 的 sort() 收到**字符串 field** 时会自己 `getColumnByField(field)` 取内部列实例
 *    再写 `column.order`（vxe 4.18 es/table/src/table.js 的 sort(sortConfs)）；
 *    传列对象则要求对象就是内部实例，而 buildColumns() 每次都换新实例 ⇒ 写不进去。
 *    `column.order` 是响应式字段，写完表头的 `sort--active` 类会随之更新。
 */
function restoreSortState() {
  const grid: any = (gridApi as any).grid;
  if (!grid) return;
  applyingSort = true;
  try {
    if (sortDir.value)
      grid.sort?.({ field: 'createdAt', order: sortDir.value });
    else grid.clearSort?.();
  } finally {
    applyingSort = false;
  }
}

/** 标签筛选变化 ⇒ 重刷表格。 */
/**
 * 拉取资源列表：先走集群缓存，缓存没有再直连 apiserver。
 *
 * @param force 增删改之后的强制重取（跳过在飞去重）。
 */
/**
 * 本页所属集群（所有集群级查询与列表取数共用的唯一来源）。
 *
 * ⚠️ 别退回 `ctx.clusterId || clusterStore.currentId`：CR 路由
 * `/k8s/cr/{group}/{resource}` 没有集群段 ⇒ 会落到「当前集群」，而列表取数用的是作用域
 * ⇒ 两条路径分叉，表现是 CR 页的 `crd-printer-columns` 打到另一台集群、额外列整组消失。
 * 详见 ./pageCluster.ts 的取证注释。
 */
const pageClusterId = computed(() =>
  resolvePageCluster({
    scopeClusterId: firstScopeOf(scopes.value, namespaced.value).clusterId,
    storeClusterId: clusterStore.currentId,
    urlClusterId: ctx.value.clusterId,
  }),
);

async function loadItems(force = false) {
  const id = pageClusterId.value || (await clusterStore.ensureClusterId());
  // 取数上下文变了 ⇒ 回第 1 页，避免「第 3 页 + 新筛选」这种页码与请求不一致
  if (queryKey.value !== lastQueryKey) {
    lastQueryKey = queryKey.value;
    pageNum.value = 1;
    // 换资源/换范围 ⇒ 排序归零（否则把「创建时间」带到不支持该列的新列表上）。
    if (sortBy.value || sortDir.value) {
      sortBy.value = '';
      sortDir.value = '';
      gridApi.grid?.clearSort?.();
    }
  }
  // 换**资源** ⇒ 筛选折叠态归零（原版：换页 = 新组件实例 ⇒ collapsed 复位）。
  // ⚠️ 换范围/换集群**不**复位：原版 ProTable 的 collapsed 是组件内状态，
  //    取数刷新不动它 —— 此前挂在「取数上下文变化」上，慢链路上首屏加载完成得晚，
  //    会把用户刚点开的「展开」又抹掉（20 环境实测：点开后立即回弹成收起态）。
  const pageKey = ctx.value.resource
    ? listPageKey(ctx.value.apiGroup, ctx.value.resource)
    : '';
  if (pageKey !== '' && pageKey !== lastPageKey) {
    // ⚠️ 首次取数**不**归零：慢链路上首屏加载完成得晚，若此时无条件归零，
    //    会把用户刚点开的「展开」抹掉（20 环境实测：点开后回弹成收起态）。
    if (lastPageKey !== '') advancedOpen.value = false;
    lastPageKey = pageKey;
  }
  // 同一次取数会被 watch(immediate) / onMounted / clusterId 变化连触发 2–3 次，
  // 密文这类大资源等于把同一个大包并发拉 2–3 份（实测 3 次 ⇒ 首屏被拖死）。
  // key = 完整取数状态：状态变了 key 就变 ⇒ 天然不会被拦；key 没变即为重复触发。
  const inflightKey = force ? `${requestKey.value}|force` : requestKey.value;
  if (inflight.tryEnter(inflightKey) === 'pending') return;
  try {
    await fetchList(id, ++loadSeq);
  } finally {
    inflight.exit(inflightKey);
  }
  // 表格渲染完才能量到内容宽 ⇒ 取数后下一帧量 + 挂观察器。
  void nextTick(() => {
    observeAdaptiveColumns();
    applyAdaptiveColumns();
  });
}

/** 单次取数：列表 + 缓存空时的直连兜底（由 loadItems 在飞去重后调用）。 */
async function fetchList(id: string, seq: number) {
  if (!id || !ctx.value.resource) {
    allRows.value = [];
    applyFilter();
    return;
  }
  // 空范围要不要取数，**分族**（2026-12-05 逐页实测原版 152 页，见 listFamily.ts）：
  //  - 直连族（原版 k8sList）：request-api 首句 `if (!singleNodeClusterLevel) return {list: []}`
  //    ⇒ 空范围**根本不发请求**；
  //  - 缓存族（原版 kbCachedList）：空范围照常查全部（pods 21 行 / nodes 8 行）。
  // 单范围没选集群 ⇒ 上游整块换成空态（k8sList 的 Re 分支），两族都不取数。
  const skipForScope =
    pickCluster.value || (directList.value && !scopeReady.value);
  if (skipForScope) {
    if (seq === loadSeq) {
      directRows.value = [];
      allRows.value = [];
      totalRows.value = 0;
      directToken.value = null;
      loading.value = false;
      applyFilter();
    }
    return;
  }
  // 权威 kind 信息（命名空间级兜底 / API 参考版本 / 删除路径）
  // 每次取数先回到「未落定」：换资源 / 换集群后不能拿上一次的 kind 当真相
  // （差异 E —— resolvedKind 现在排在菜单 scopeType 之前，残留会传染下一屏）。
  resolvedKind.value = null;
  kindSettled.value = false;
  resolvedKind.value = await resolveKindInfo(
    id,
    ctx.value.apiGroup,
    ctx.value.resource,
  );
  // 问过了：为空即「集群里没有这个资源」，namespaced 据此落到集群级
  kindSettled.value = true;
  // CRD 打印列只在未登记资源上取
  await loadPrinterColumns(id);

  loading.value = true;
  // 分组视图要的每集群同步状态（cache-status），与数据并行取
  const statusTask = loadCacheStatus(ctx.value.apiGroup, ctx.value.resource);
  try {
    let rows: Record<string, any>[] = [];
    let total = 0;
    if (directList.value) {
      // 直连族：走 /cluster-cache/direct（首块 100 条；更多靠 continueToken 累加）
      directToken.value = null;
      rows = await fetchDirectRows(id);
      total = rows.length;
    } else {
      try {
        const res: any = await listClusterCache({
          // 参数口径对齐原版（§5.14 差异 A）：默认态原版**不传** aliveType，
          // 改传 abnormalWorkloadFirst=true（异常工作负载优先）；只有切到
          // 「已删除」筛选时才传 aliveType=dead（原版同）。
          ...(aliveType.value === 'dead'
            ? { aliveType: 'dead' as const }
            : { abnormalWorkloadFirst: abnormalFirstParam() }),
          // 「创建时间」范围：按「时区」把墙上时间换算成 RFC3339（结束补 999 毫秒）。
          ...createTimeParams(),
          // 「失效时间」区间（原版 DeleteTimePicker ⇒ deleteTimeStart/End）
          ...(deleteTimeRange.value.length === 2
            ? {
                deleteTimeStart: deleteTimeRange.value[0],
                deleteTimeEnd: deleteTimeRange.value[1],
              }
            : {}),
          // 事件类型（原版 events 页类型列 select ⇒ column1 等值过滤）
          ...(eventType.value ? { column1: eventType.value } : {}),
          apiGroup: ctx.value.apiGroup,
          namespaced: namespaced.value ? 'true' : 'false',
          pageNum: pageNum.value,
          pageSize: pageSize.value,
          // 名称关键字交给服务端（LIKE 匹配），否则只会过滤当前这一页
          name: keyword.value.trim() || undefined,
          // 排序口径对齐原版：ClusterCacheController 的 orderBy 默认值是 "name"、
          // 原版列表页 prop 也是 orderBy:{default:"name"}。按创建时间倒序时，
          // 体积巨大的 helm release Secret 全挤在第 1–2 页（实测 1.69 MB / 5.98 MB，
          // 第 2 页在这条链路上直接被中断）；按 name 则是 244 KB / 781 KB（原版 236 KB）。
          // ⚠️ 只能是 "name"：后端把 "name,asc" 当「非 name」落到 creation DESC。
          // 排序（ISSUE-138）：用户点了「创建时间」表头就带 orderBy=creationTime +
          // sortOrder；否则保持默认 `name`（大体积 helm Secret 不挤在第 1 页）。
          orderBy: sortBy.value || 'name',
          ...(sortBy.value && sortDir.value
            ? { sortOrder: sortDir.value }
            : {}),
          resource: ctx.value.resource,
          ...activeScopeQuery.value,
        });
        total = Number(res?.total ?? res?.data?.total ?? 0);
        // 缓存里有数据 ⇒ 兜底列表作废（否则翻页还会串用上一份直连结果）
        directRows.value = [];
        rows = unwrapList(res).map((it: any) => {
          const row = toRow(
            it?.data ?? it,
            it?.clusterName || clusterNameOf(id),
          );
          // 缓存项的 id / deleteTime 不在 K8s 对象里，单独挂到行上：
          // deleteTime 有值 ⇒ 该对象在 K8s 侧已删除，只能用 id 清缓存
          // （上游 index-DDJmL92w.js 的 ge() 分支）。
          row.__cacheId = it?.id ?? '';
          row.__clusterId = String(it?.clusterId ?? id);
          row.deleteTime = it?.deleteTime ?? '';
          return row;
        });
      } catch {
        rows = [];
        // 请求失败时不要留着上一次的总数（否则分页器显示旧页数、且兜底被跳过）
        total = 0;
      }
      // 已删除态只在缓存里存在，直连 apiserver 兜底无意义。
      // 缓存空 ⇒ 直连 apiserver 取整份列表，再按当前页切片（翻页复用同一份）。
      if (rows.length === 0 && total === 0 && aliveType.value === 'alive') {
        try {
          const res: any = await k8sList(
            id,
            ctx.value.apiGroup,
            ctx.value.resource,
            directNamespace.value,
          );
          directRows.value = (res?.items ?? []).map((it: any) =>
            toRow(it, clusterNameOf(id)),
          );
        } catch {
          directRows.value = [];
        }
      }
      if (directRows.value.length > 0) {
        total = directRows.value.length;
        const from = (pageNum.value - 1) * pageSize.value;
        rows = directRows.value.slice(from, from + pageSize.value);
      }
    }
    // 慢链路上翻页时，上一页的响应可能后到 ⇒ 丢弃，别盖掉当前页
    if (seq !== loadSeq) return;
    totalRows.value = total;
    allRows.value = rows;
  } finally {
    loading.value = false;
    void statusTask;
    applyFilter();
  }
}

/**
 * 直连族取数：对齐原版 `k8sList` 的 `/cluster-cache/direct`。
 *
 * clusterId 取单范围集群（多范围取首项 —— 原版 `k8sList` 只认 `singleNodeClusterLevel`）；
 * namespace 取范围里的名称空间（集群级或 `*` ⇒ 不带）；limit = 原版 chunkSize（默认 100）。
 */
async function fetchDirectRows(
  clusterId: string,
): Promise<Record<string, any>[]> {
  const first = firstScopeOf(scopes.value, namespaced.value);
  const cid =
    scopeMode.value === 'search' ? clusterId : first.clusterId || clusterId;
  const rawNs =
    scopeMode.value === 'search' ? namespace.value : first.namespace;
  const ns = rawNs === '*' ? '' : rawNs;
  const res: any = await listK8sObjectDirectly({
    apiVersion: effectiveApiVersion.value,
    clusterId: cid,
    limit: 100,
    name: keyword.value.trim() || undefined,
    namespace: namespaced.value && ns ? ns : undefined,
    resource: ctx.value.resource,
  });
  directToken.value = res?.continueToken || null;
  return (Array.isArray(res?.list) ? res.list : []).map((it: any) =>
    directRowOf(it, cid),
  );
}

/** 直连行 ⇒ 表格行（字段与缓存行对齐：__cacheId / __clusterId）。 */
function directRowOf(it: any, clusterId: string): Record<string, any> {
  const row = toRow(
    it?.data ?? it,
    it?.clusterName || clusterNameOf(clusterId),
  );
  row.__cacheId = it?.id ?? '';
  row.__clusterId = String(it?.clusterId ?? clusterId);
  return row;
}

/** 直连族「加载更多」：沿用 continueToken 追加一页（原版 accumulate 口径）。 */
async function loadMoreDirect() {
  if (!directToken.value || directLoadingMore.value) return;
  directLoadingMore.value = true;
  try {
    const first = firstScopeOf(scopes.value, namespaced.value);
    const cid =
      scopeMode.value === 'search'
        ? ctx.value.clusterId || clusterStore.currentId
        : first.clusterId;
    const rawNs =
      scopeMode.value === 'search' ? namespace.value : first.namespace;
    const ns = rawNs === '*' ? '' : rawNs;
    const res: any = await listK8sObjectDirectly({
      apiVersion: effectiveApiVersion.value,
      clusterId: cid,
      continueToken: directToken.value,
      limit: 100,
      namespace: namespaced.value && ns ? ns : undefined,
      resource: ctx.value.resource,
    });
    const more = (Array.isArray(res?.list) ? res.list : []).map((it: any) =>
      directRowOf(it, cid),
    );
    directToken.value = res?.continueToken || null;
    allRows.value = [...allRows.value, ...more];
    totalRows.value = allRows.value.length;
    applyFilter();
  } catch {
    directToken.value = null;
  } finally {
    directLoadingMore.value = false;
  }
}

/**
 * 取 CRD 打印列（crd-printer-columns）。
 *
 * 上游 index-DYdIBwaa.js 是「CRD 资源列表页」整页专用；复刻端是「一套通用页」，
 * ⇒ 用「是否在 columns.ts 登记过」区分：未登记即视为 CRD 实例，走后端打印列。
 * 内置资源不请求（既省一次请求，也避免内置列与打印列重复）。
 */
async function loadPrinterColumns(clusterId: string) {
  crdColumns.value = [];
  crScope.value = '';
  if (!isCustomResource.value) return;
  try {
    const list = await crdPrinterColumns({
      apiGroup: ctx.value.apiGroup,
      clusterId,
      resource: ctx.value.resource,
    });
    crdColumns.value = Array.isArray(list) ? list : [];
  } catch {
    crdColumns.value = [];
  }
  // CR 路由：顺带用 CRD 自身判定作用域（菜单口径对定制资源不可靠）
  if (isCrRoute.value && ctx.value.apiGroup) {
    try {
      const crd = await k8sGetPath(
        clusterId,
        `/apis/apiextensions.k8s.io/v1/customresourcedefinitions/${ctx.value.resource}.${ctx.value.apiGroup}`,
      );
      const scope = String(crd?.spec?.scope ?? '');
      crScope.value =
        scope === 'Cluster' || scope === 'Namespaced' ? scope : '';
    } catch {
      crScope.value = '';
    }
  }
}

/** K8s 对象删除路径（/k8s-api 代理的 apiserver 原生路径）。 */
function deletePathOf(row: any): string {
  const raw = row?.__raw ?? row;
  const name = String(raw?.metadata?.name ?? row?.name ?? '');
  if (!name) return '';
  const base = ctx.value.apiGroup
    ? `/apis/${ctx.value.apiGroup}/${effectiveVersion.value}`
    : `/api/${effectiveVersion.value}`;
  const ns = String(raw?.metadata?.namespace ?? row?.namespace ?? '');
  const nsSegment = ns ? `/namespaces/${ns}` : '';
  return `${base}${nsSegment}/${ctx.value.resource}/${encodeURIComponent(name)}`;
}

/**
 * 行删除：缓存里的「已删除对象」清缓存，其余走 K8s 删除。
 *
 * 上游 index-DDJmL92w.js 的 ge()：
 *   `deleteTime == null` ⇒ handleK8sDelete(...)
 *   `deleteTime != null` ⇒ confirm → deleteClusterCacheItems({ids:[row.id]})
 * 不能反着来：对已删对象发 K8s DELETE 只会拿到 404。
 */
async function removeRow(row: any) {
  const isCacheOnly = Boolean(row?.deleteTime);
  const label = String(row?.name ?? '');
  try {
    await ElMessageBox.confirm(
      isCacheOnly
        ? '该对象已在 Kubernetes 侧删除，此操作只清理缓存项，是否继续？'
        : `确定要删除 ${label} 吗？`,
      isCacheOnly ? '删除缓存项' : '删除对象',
      { cancelButtonText: '取消', confirmButtonText: '删除', type: 'warning' },
    );
  } catch {
    return;
  }
  const clusterId = ctx.value.clusterId || clusterStore.currentId;
  if (!clusterId) {
    ElMessage.warning('缺少集群信息');
    return;
  }
  deleting.value = label;
  try {
    if (isCacheOnly) {
      const cacheId = String(row?.__cacheId ?? '');
      if (!cacheId) {
        ElMessage.warning('缺少缓存项 id，无法清缓存');
        return;
      }
      // 返回值是**实际删除行数**。上游 ClusterCacheService.deleteClusterCacheItems
      // 走 `delete from kb_cluster_sync_data where id in …`（只清**存活表**
      // ClusterSyncDataMapper.java:110-111）⇒ 对「已删除对象」行（在
      // kb_cluster_sync_data_deleted 里）恒为 0 —— 43 实测同一 id 返回 data:0。
      // 这里如实报 0，不谎报成功（上游会静默成功，属上游缺陷，已在台账记明）。
      const deleted = await deleteClusterCacheItems([cacheId]);
      const affected = typeof deleted === 'number' ? deleted : 0;
      if (affected > 0) {
        ElMessage.success(`已删除 ${affected} 条缓存项`);
      } else {
        ElMessage.warning(
          '未删除任何缓存项：该端点只清理存活表（kb_cluster_sync_data），不覆盖已删除对象表',
        );
      }
    } else {
      const path = deletePathOf(row);
      if (!path) {
        ElMessage.warning('无法解析对象路径');
        return;
      }
      await k8sDeletePath(clusterId, path);
      ElMessage.success('已提交删除');
    }
    await loadItems(true);
  } catch (error: any) {
    ElMessage.error(error?.message ?? '删除失败');
  } finally {
    deleting.value = '';
  }
}

/** 「查看」⇒ 资源详情页。 */
function goDetail(row: any) {
  const name = row?.name;
  if (!name) return;
  const path = objectDetailPath({
    apiGroup: ctx.value.apiGroup,
    clusterId: ctx.value.clusterId || clusterStore.currentId,
    name,
    namespace: row?.namespace || ctx.value.namespace,
    resource: ctx.value.resource,
  });
  if (path) {
    router.push(path).catch(() => undefined);
  }
}

/** HPA「Reference」列的跳转目标（spec.scaleTargetRef）。 */
function referenceTarget(row: any): any {
  const ref = (row?.__raw ?? row)?.spec?.scaleTargetRef;
  return ref?.kind && ref.name ? ref : null;
}

/** 「Reference」可点 ⇒ 跳被伸缩对象的详情页（原版点后 title 变「部署详情」）。 */
function goReference(row: any) {
  const ref = referenceTarget(row);
  if (!ref) return;
  const path = objectDetailPath({
    apiVersion: ref.apiVersion,
    clusterId:
      row?.__clusterId || ctx.value.clusterId || clusterStore.currentId,
    name: ref.name,
    namespace: row?.namespace || ctx.value.namespace,
    resource: kindToResource(ref.kind),
  });
  if (path) {
    router.push(path).catch(() => undefined);
  }
}

/**
 * events「关联对象」列的跳转目标（原版 routeToInvolvedObject-B4K6roxW.js）。
 *
 * 原版口径：取 involvedObject 的 apiVersion（v1/null ⇒ "api/v1"）、namespace、
 * kind ⇒ 按 kind 换算出 resource ⇒ 跳该对象的详情页；
 * 找不到对应详情页时报「系统中没有与 {apiVersion}/{resource} 对应的详情页」。
 */
function involvedTarget(row: any): any {
  const involved = (row?.__raw ?? row)?.involvedObject ?? {};
  if (!involved?.kind || !involved?.name) return null;
  return involved;
}

/** events「关联对象」名称可点 ⇒ 跳被关联对象详情。 */
function goInvolvedObject(row: any) {
  const target = involvedTarget(row);
  if (!target) return;
  const path = objectDetailPath({
    apiVersion: target.apiVersion,
    clusterId:
      row?.__clusterId || ctx.value.clusterId || clusterStore.currentId,
    name: target.name,
    namespace: target.namespace,
    resource: kindToResource(target.kind),
  });
  if (path) {
    router.push(path).catch(() => undefined);
  }
}

/** 行展开面板要用的集群 id（优先行上的，兼容多集群缓存行）。 */
function expandClusterId(row: any): string {
  return String(
    row?.__clusterId ?? ctx.value.clusterId ?? clusterStore.currentId ?? '',
  );
}

/** 行展开面板要用的集群 K8s 版本（serviceaccounts 的 1.24 判定要用）。 */
function expandClusterVersion(row: any): string {
  const id = expandClusterId(row);
  const c: any = (clusters.value ?? []).find(
    (x: any) => String(x?.metadata?.uid ?? x?.uid ?? '') === id,
  );
  const v = c?.status?.k8sVersion;
  if (!v) return '';
  return typeof v === 'string' ? v : String(v?.gitVersion ?? '');
}

/** 展开面板里 Service「访问」按钮 ⇒ 复用列表页的服务代理弹窗。 */
function onExpandProxy(payload: { port?: number; row?: any }) {
  const row = payload?.row;
  const port = Number(payload?.port);
  if (!row || !Number.isFinite(port) || port <= 0) return;
  openServiceProxy(row, port);
}

/** 「日志/终端」：容器组直接进日志页；工作负载先进详情页（由详情页列 Pod）。 */
function openLogs(row: any) {
  const name = row?.name;
  if (!name) return;
  const cid = ctx.value.clusterId || clusterStore.currentId;
  const res = ctx.value.resource;
  if (res === 'pods') {
    const ns = String(row?.namespace ?? ctx.value.namespace ?? '');
    router
      .push(
        `/k8s/${encodeURIComponent(
          String(cid),
        )}/api/v1/namespaces/${encodeURIComponent(
          ns,
        )}/pods/${encodeURIComponent(String(name))}/log`,
      )
      .catch(() => undefined);
    return;
  }
  goDetail(row);
}

/** 「编辑」⇒ 资源编辑页。 */
function goEdit(row: any) {
  const name = row?.name;
  if (!name) return;
  const path = objectDetailPath({
    apiGroup: ctx.value.apiGroup,
    clusterId: ctx.value.clusterId || clusterStore.currentId,
    name,
    namespace: row?.namespace || ctx.value.namespace,
    resource: ctx.value.resource,
  });
  if (!path) return;
  router.push(`${path}/edit`).catch(() => undefined);
}

/**
 * 「新增XXX」⇒ 打开原版同款创建弹窗（500px→800px el-dialog）。
 *
 * 上游：列表页工具条的「新增」打开 create 弹窗并把当前「集群/名称空间」作为默认值，
 * 弹窗里再选 表单/YAML/从已有对象复制。此前本仓是跳一条注入的 `{path}/create` 独立路由
 * （86 条），已停掉（见 router/menu-adapter.ts）。
 */
function goCreate() {
  const meta: any = currentMenuNode.value?.meta;
  // 「新增」的目标范围按当前**范围**走（上游 ge() / createInScope）：
  // 单范围用两个下拉；多范围取勾选首项；一项都没勾则取树里第一个集群，
  // 名称空间级资源再退到该集群的第一个名称空间 —— 不是「当前集群」。
  const target = createScopeOf({
    clusterId: singleCluster.value,
    firstNamespaceOf: (clusterId) => nsByCluster.value[clusterId]?.[0] ?? '',
    mode: scopeMode.value,
    namespaced: namespaced.value,
    namespace: namespace.value,
    scopes: scopes.value,
    treeClusters: clusterOptions.value.map((item) => item.id),
  });
  const clusterId =
    target.clusterId || ctx.value.clusterId || clusterStore.currentId;
  const rawNamespace = String(target.namespace ?? '').trim();
  const ns =
    namespaced.value && rawNamespace && rawNamespace !== '*'
      ? rawNamespace
      : '';
  createDialogRef.value?.show(
    {
      apiGroup: ctx.value.apiGroup,
      canCreateFromForm: meta?.canCreateFromForm === true,
      canCreateFromYaml: meta?.canCreateFromYaml !== false,
      namespaced: namespaced.value,
      resource: ctx.value.resource,
    },
    clusterId,
    ns,
  );
}

/** 取当前资源在各集群的缓存同步状态（分组视图的「最近更新 / 状态」）。 */
async function loadCacheStatus(apiGroup: string, resource: string) {
  if (!resource) {
    cacheStatusItems.value = [];
    cacheSyncType.value = '';
    return;
  }
  try {
    const res: any = await getCacheStatus({ apiGroup, resource });
    cacheStatusItems.value = (res?.items ?? []) as CacheStatusItem[];
    // 面板「更新方式」取响应**顶层** type（watch / polling / none），不是条目字段
    cacheSyncType.value = String(res?.type ?? '');
    cachePollingMinutes.value = Number(res?.pollingIntervalInMinutes ?? 0) || 0;
  } catch {
    cacheStatusItems.value = [];
    cacheSyncType.value = '';
  }
}

/**
 * 页头「缓存生效」popover 的行（每集群一行）。
 *
 * 对齐原版 `.kb-cache` 面板：列依次是 集群 / 已缓存对象 / 最近同步 / 状态。
 * 计数取 `cache-status` 的 objectCount（缓存里真实有多少条），不拿当前页行数充数
 * —— 原版实测 pods 面板显示 177，与分页器 Total 同源。
 */
const cacheStatusRows = computed(() =>
  (cacheStatusItems.value ?? [])
    .map((it) => {
      const { status, statusTone } = cacheStatusOf(it);
      const clusterId = String(it?.clusterId ?? '');
      return {
        cachedCount: Number(it?.objectCount ?? 0),
        clusterId,
        clusterName: it?.clusterName || clusterNameOf(clusterId),
        // 最近同步「有增量就用增量」，与原版口径一致（不回落到创建时间）
        lastUpdated: it?.incrementalSyncEndTime || it?.fullSyncEndTime || '',
        status,
        statusTone,
      };
    })
    .toSorted((a, b) => a.clusterName.localeCompare(b.clusterName)),
);

/** 面板标题：`<Kind> <group>/<resource>`（原版实测 `Pod core / pods`）。 */
const cachePanelHead = computed(() => {
  const kind = String(
    cacheStatusItems.value[0]?.k8sKind || resourceTitle.value || '',
  );
  const group = ctx.value.apiGroup || 'core';
  return `${kind} ${group} / ${ctx.value.resource}`.trim();
});

/**
 * 面板「更新方式」+ 引导句。
 *
 * 文案取自原版语言包 `cacheStatus.*`（modeWatch/modePolling/modeNoCache +
 * leadWatch/leadPolling/noCacheExplain）。
 */
const cachePanelMode = computed(() => {
  const minutes = cachePollingMinutes.value;
  if (cacheSyncType.value === 'watch') {
    return {
      label: '实时',
      lead: '列表数据来自 KuBuddy 本地缓存，无需每次打开都直连集群',
    };
  }
  if (cacheSyncType.value === 'polling') {
    return {
      label: '轮询',
      lead: `列表数据来自 KuBuddy 本地缓存，每 ${minutes} 分钟刷新一次`,
    };
  }
  if (cacheSyncType.value === 'none') {
    return {
      label: '无缓存',
      lead: '该资源类型未启用缓存，列表数据直接来自 kubernetes apiServer（数据最新，但集群较多时较慢）',
    };
  }
  return null;
});

/** 面板汇总：集群数 / 健康度 / 已缓存对象 / 最近全量同步（原版 summary 段同源）。 */
const cachePanelSummary = computed(() => {
  const items = cacheStatusItems.value ?? [];
  const objects = items.reduce((n, it) => n + Number(it?.objectCount ?? 0), 0);
  const abnormal = items.filter(
    (it) => cacheStatusOf(it).statusTone !== 'ok',
  ).length;
  // 「最近」= 各集群全量同步结束时间里的最大值（原版显示 6 hours ago 同源）
  const lastFullSync = items
    .map((it) => String(it?.fullSyncEndTime ?? ''))
    .filter(Boolean)
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .pop();
  return {
    clusters: `${items.length} 个集群`,
    health: abnormal > 0 ? `${abnormal} 个异常` : '全部正常',
    lastFullSync: lastFullSync ? relativeTime(lastFullSync) : '',
    objects: `已缓存 ${objects} 个对象`,
  };
});

/** 状态语气 ⇒ el-tag 类型（原版面板里状态是 el-tag）。 */
function statusTagType(
  tone: 'error' | 'ok' | 'unknown' | 'warn',
): 'danger' | 'info' | 'success' | 'warning' {
  if (tone === 'ok') return 'success';
  if (tone === 'warn') return 'warning';
  if (tone === 'error') return 'danger';
  return 'info';
}

/** 点集群名 ⇒ 集群详情的同步状态页（原版实测跳 `/cluster/clusters/<uid>?tab=sync`）。 */
function openClusterSync(clusterId: string) {
  if (!clusterId) return;
  void router.push({
    path: `/cluster/clusters/${clusterId}`,
    query: { tab: 'sync' },
  });
}

/**
 * 就绪列的两个数字（原版「就绪」列：ready/replicas）。
 *
 * ⚠️ 两类数据源（20 环境实测，2026-12-09）：
 *   · 工作负载类（deployments / daemonsets / statefulsets / jobs…）：
 *     `status.readyReplicas` + `spec.replicas`；
 *   · **pods 没有这两个字段**（行映射里是空串）⇒ 直接拼会得到 `/`
 *     （复刻此前就是这个 bug，原版显示 `1/1`）。pods 用 columns.ts 按
 *     `containerStatuses` 算好的 `readyText`（形如 `1/1`）。
 */
function readyParts(row: any): [number, number] {
  const rr = row?.readyReplicas;
  if (rr !== undefined && rr !== null && rr !== '') {
    return [Number(rr), Number(row?.replicas ?? 0)];
  }
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(row?.readyText ?? ''));
  if (m) return [Number(m[1]), Number(m[2])];
  return [Number(rr ?? 0), Number(row?.replicas ?? 0)];
}

/** 就绪文案。 */
function readyText(row: any): string {
  const [ready, total] = readyParts(row);
  return `${ready}/${total}`;
}

/** 就绪判定（决定「就绪」标签的语义色）。 */
function isReady(row: any): boolean {
  const [ready, total] = readyParts(row);
  return total > 0 && ready >= total;
}

/**
 * 「就绪」列的三色标签与悬浮提示（#741，对齐原版 v4.3.7.3）。
 *
 * Deployment 按发布阶段定色（failed→danger / progressing→warning /
 * complete→success / paused 与 scaledToZero→info），只有 failed / progressing
 * 才挂提示；StatefulSet / DaemonSet 按就绪数 vs 期望数定色（三色 + primary）。
 * 其它 kind（Pod、ReplicaSet…）返回 null ⇒ 沿用旧的二色渲染。
 */
function readyCell(row: any) {
  return readyCellOf(row?.__raw);
}

/** 提示行右侧取值的类名（原版 `text-mono`，Deployment 的「状态」值再加 `tt-phase`）。 */
function readyRowValueClass(item: { mono: boolean; phase?: boolean }) {
  return { 'text-mono': item.mono, 'tt-phase': item.phase === true };
}

/** 「刷新」：重新取数，**不动地址栏**（原版实测 u6：填了名称点刷新，URL 没变）。 */
function reload() {
  loadItems(true);
}

/** 「查询」（含名称框回车）：写地址栏 + 重新取数（原版实测 u1/u3）。 */
function onSearch() {
  syncListQuery();
  loadItems(true);
}

/**
 * 自动刷新（原版 refresh_repeat 组件，index-BKoGh5c-.js）。
 * 选项 value = "秒数,次数"：每 N 秒刷新一次，共 M 次，跑完自动回到「自动刷新」档。
 */
const REFRESH_OPTIONS = [
  { label: '自动刷新', value: '-1,0' },
  { label: '1 分钟内，每 2 秒刷新', value: '2,30' },
  { label: '3 分钟内，每 2 秒刷新', value: '2,90' },
  { label: '5 分钟内，每 3 秒刷新', value: '3,100' },
  { label: '10 分钟内，每 5 秒刷新', value: '5,120' },
  { label: '10 分钟内，每 10 秒刷新', value: '10,60' },
];
const refreshOption = ref('-1,0');
/** 剩余刷新次数（0 = 未在自动刷新）。 */
const refreshRemaining = ref(0);
let refreshTimer: null | ReturnType<typeof setTimeout> = null;

function stopRefresh() {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  refreshRemaining.value = 0;
  refreshOption.value = '-1,0';
}

function tickRefresh(seconds: number, remaining: number) {
  refreshTimer = setTimeout(async () => {
    // 一轮刷新结束后再排下一轮（与原版一致：取数期间不并发）
    await loadItems();
    const left = remaining - 1;
    refreshRemaining.value = left;
    if (left > 0) tickRefresh(seconds, left);
    else stopRefresh();
  }, seconds * 1000);
}

watch(refreshOption, (raw) => {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  if (raw === '-1,0') {
    refreshRemaining.value = 0;
    return;
  }
  const [seconds, count] = String(raw).split(',').map(Number);
  if (!seconds || !count) return;
  refreshRemaining.value = count;
  tickRefresh(seconds, count);
});

onBeforeUnmount(stopRefresh);

// 窗口尺寸变化会影响动作可用宽度 ⇒ 重测操作列宽（原版用 ResizeObserver 观察表格容器）。
onMounted(() => {
  window.addEventListener('resize', () => {
    actionColumnResized = true;
    syncActionColumnWidth();
    void nextTick(() => applyAdaptiveColumns());
  });
  // 注册排序态来源 ⇒ 全局观察器持续把 vxe 的排序控件换成原版同构的
  // button.caret-wrapper，并按页面三态刷新高亮与 aria-sort。
  watchSortStates(() => sortStates(), document.querySelector('.kb-list'));
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', syncActionColumnWidth);
});

/** 分页器翻页（原版 el-pagination 的 current-change）。 */
function onPageChange(next: number) {
  pageNum.value = next || 1;
  loadItems();
}

/** 分页器换每页条数（原版 el-pagination 的 size-change，回到第 1 页）。 */
function onPageSizeChange(size: number) {
  pageSize.value = size || PAGE_SIZE;
  pageNum.value = 1;
  // 原版实测（u5）：换每页条数会写进地址栏；选回默认档就把 `pageSize` 去掉。
  syncListQuery();
  loadItems();
}

/** 表格勾选的行（vxe 的选中记录）。 */
function pickedRows(): any[] {
  const grid: any = (gridApi as any)?.grid;
  return grid?.getCheckboxRecords?.() ?? [];
}

/** 勾选变化 ⇒ 刷新批量按钮可用性。 */
function syncSelection() {
  selectedCount.value = pickedRows().length;
}

/**
 * 已选行的缓存行 id（导出对话框「已选 N 项」档下发）。
 *
 * ⚠️ 不能用 computed：pickedRows() 读的是 vxe grid 的内部状态，**不是响应式源**，
 *    computed 会把第一次求值的结果缓存住 ⇒ 勾选后拿到的仍是空数组。
 *    ⇒ 在打开导出对话框的那一刻取值（openExport）。
 */
const selectedRowIds = ref<string[]>([]);

/**
 * 当前页展示的行数（导出对话框「当前页 N 行」口径）。
 *
 * 直连族：服务端分页 ⇒ 按 pageNum/pageSize 与 totalRows 算；
 * 缓存族：客户端分页（vxe）⇒ 取表格当前页的行数。
 */
/**
 * 当前页的**表格行数据**（导出列推导用）。
 *
 * 原版 `Ja(apiGroup, resource, tableData)` 用当前页数据判断
 * 「哪些列取不到值 ⇒ 只界面展示、不导出」⇒ 需要行对象。
 *
 * ⚠️ 不能从 vxe 实例取：复刻是**服务端分页**（数据直接 setGridOptions 灌进 grid），
 * vxe 内部的 getTableData/getData 在这种模式下不一定返回当前页数据
 * ⇒ 这里在装载处直接留一份引用（口径与 grid 里的行对象完全一致）。
 */
const currentPageRows = ref<Record<string, any>[]>([]);

const currentPageRowCount = computed(() => {
  const grid: any = (gridApi as any)?.grid;
  const paged = grid?.getData?.();
  if (Array.isArray(paged) && paged.length > 0) {
    const page = grid?.getPageData?.();
    if (Array.isArray(page)) return page.length;
  }
  const from = (pageNum.value - 1) * pageSize.value;
  const total = totalRows.value || 0;
  return Math.max(0, Math.min(pageSize.value, total - from));
});

/**
 * 导出列的**运行时追加列**（原版「集群」列由表格列组装时插在名称之后，
 * 不在静态列定义里 ⇒ 原版导出列同样含「集群」）。
 */
const exportExtraColumns = computed(() => [
  // 「集群」列在名称之后（与原版表格列序一致）。
  { after: 'name', field: 'clusterName', title: '集群' },
  // 「操作」列在末尾，且原版也在排除集里（type=operation）⇒ 计入「仅界面展示，不会导出」。
  { after: 'end', exportable: false, field: 'action', title: '操作' },
]);

/**
 * 导出按钮的禁用态（原版 `disabled: !!te.value`）。
 *
 * 原版 `te`：
 *   · 没有可导出列 ⇒ 「本页暂无可导出列」；
 *   · 有列但当前页无数据、也没有已选行 ⇒ 「暂无可导出数据」。
 * ⇒ 无数据且无已选时禁用；已有专属列的资源（nodes/pods/deployments）按原版
 *   `xe` 短路（专属列存在时 te 恒为空）⇒ 永不禁用。
 */
const exportButtonDisabled = computed(() => {
  if (selectedCount.value > 0) return false;
  return currentPageRows.value.length === 0;
});

/** 工作负载类资源才支持批量重启 / 伸缩 / 创建副本（对齐原版行级能力）。 */
const WORKLOAD_RESOURCES = new Set([
  'daemonsets',
  'deployments',
  'statefulsets',
]);

/**
 * 支持**副本伸缩**的工作负载（复刻原版逐 chunk 矩阵）。
 *
 * 真相源：原版前端产物逐 chunk 反查（`frontend/dist/assets/js/`）：
 *   - `index-CK330gch.js`（apps/deployments）  → tableButtons: 批量重启 + 批量伸缩
 *   - `index-D_HRd2ks.js`（apps/statefulsets） → tableButtons: 批量重启 + 批量伸缩
 *   - `index-Q50WvkOb.js`（apps/daemonsets）   → tableButtons: **只有批量重启**
 *     （该 chunk 的 tableButtons 段里没有 batchScale 键 ⇒ 原版 daemonsets 页
 *      **不渲染**「批量伸缩」按钮）
 *   - 其余 111 个资源页 chunk 两种按钮都没有。
 * 语义上也自洽：daemonsets 没有 replicas / scale 子资源，伸缩对它无意义。
 */
const SCALABLE_RESOURCES = new Set(['deployments', 'statefulsets']);

/** 行级「日志/终端」入口（对齐原版：容器组与工作负载行都有）。 */
const LOGGABLE_RESOURCES = new Set([
  'daemonsets',
  'deployments',
  'jobs',
  'pods',
  'statefulsets',
]);
/** 原版这些资源的行级操作只有 YAML / 删除。 */
const NO_COPY = new Set(['endpointslices', 'events', 'nodes', 'pods']);
/**
 * 工具栏「批量创建副本」额外隐藏的资源（原版实测无此按钮）。
 *
 * 取证（原版 / 复刻同页对拍 header 按钮）：
 *   /k8s/api/namespaces         原版 新增/删除/导出 CSV          （无「批量创建副本」）
 *   /k8s/coordination.k8s.io/leases  原版 新增/删除/导出 CSV      （无「批量创建副本」）
 *   endpoints / bindings / componentstatuses / replicasets /
 *   controllerrevisions 两侧都无工具栏按钮（[]），无可比项。
 * 行级「创建副本」的判据仍走 NO_COPY（原版这些页 0 行，行操作无法取证）。
 */
const NO_BATCH_COPY = new Set([...NO_COPY, 'leases', 'namespaces']);
const NO_EDIT = new Set([
  'customresourcedefinitions',
  'endpointslices',
  'events',
  'nodes',
  'pods',
]);

/**
 * Service 行「访问」：原版是 el-popover 列出 **TCP 且有 targetPort** 的端口，
 * 点某个端口即对它发起代理（原版 index-82IdvAw6.js 的 A()/O()）。
 */
function servicePorts(
  row: any,
): { name: string; port: number; text: string }[] {
  const spec = (row?.__raw ?? row)?.spec ?? {};
  const list = Array.isArray(spec?.ports) ? spec.ports : [];
  const out: { name: string; port: number; text: string }[] = [];
  for (const p of list) {
    const protocol = p?.protocol ?? 'TCP';
    if (protocol !== 'TCP') continue;
    if (
      p?.targetPort === null ||
      p?.targetPort === undefined ||
      p?.targetPort === ''
    )
      continue;
    const name = String(p?.name ?? '');
    // 原版文案：8080→http/TCP（无端口名时只留 8080/TCP）
    out.push({
      name,
      port: Number(p?.port),
      text: name ? `${p.port}→${name}/${protocol}` : `${p.port}/${protocol}`,
    });
  }
  return out;
}

/** 行的集群 uid（行上只有集群名字，代理接口按 uid 取数）。 */
function clusterIdOf(row: any): string {
  const name = String(row?.clusterName ?? '');
  const hit = (clusters.value ?? []).find(
    (c: any) => clusterStore.nameOf(c) === name,
  );
  return String(
    clusterStore.uidOf(hit) ||
      ctx.value.clusterId ||
      clusterStore.currentId ||
      '',
  );
}

/**
 * CRD 行「定制资源列表」：原版 index-D2fqRGxU.js 的 ot()/K()。
 * 目标路径 /k8s/cr/<group>/<plural>（CRD 名 = <plural>.<group>，取 . 前那截）；
 * 路由未加载时原版只提示、不跳转。
 */
function crListPathOf(row: any): string {
  const raw = row?.__raw ?? row;
  const group = String(raw?.spec?.group ?? '');
  const name = String(raw?.metadata?.name ?? '');
  if (!group || !name) return '';
  return `/k8s/cr/${group}/${name.split('.', 1)[0]}`;
}

function goCrList(row: any) {
  const path = crListPathOf(row);
  if (!path) return;
  const exists = router.getRoutes().some((r: any) => String(r.path) === path);
  if (!exists) {
    ElMessage.warning('该定制资源的菜单尚未加载，请刷新页面后重试');
    return;
  }
  router.push({ path, query: { clusterId: clusterIdOf(row) } });
}

/** 行级「访问」打开代理对话框（复用详情页同一个组件）。 */
function openServiceProxy(row: any, port: number) {
  proxyRow.value = row;
  proxyPort.value = port;
  proxyVisible.value = true;
}

/** 批量按钮可用性。 */
const batchable = computed(
  () => WORKLOAD_RESOURCES.has(ctx.value.resource) && selectedCount.value > 0,
);

/** 对象的集合路径（创建副本 / 伸缩用）。 */
function collectionPathOf(row: any): string {
  const base = ctx.value.apiGroup
    ? `/apis/${ctx.value.apiGroup}/${effectiveVersion.value}`
    : `/api/${effectiveVersion.value}`;
  const ns = String(row?.namespace ?? '');
  return `${base}${ns ? `/namespaces/${ns}` : ''}/${ctx.value.resource}`;
}

/** 提交给 apiserver 的对象体：剥掉服务端字段（否则 4xx）。 */
function cleanBody(raw: any): any {
  // eslint-disable-next-line unicorn/prefer-structured-clone -- raw 可能是 Vue 响应式代理，structuredClone 会抛 DataCloneError
  const body = JSON.parse(JSON.stringify(raw ?? {}));
  const meta = (body.metadata ??= {});
  for (const key of [
    'creationTimestamp',
    'generation',
    'managedFields',
    'resourceVersion',
    'selfLink',
    'uid',
  ]) {
    delete meta[key];
  }
  delete body.status;
  return body;
}

/** 单个对象删除（行级与批量共用）。 */
async function deleteOne(row: any, clusterId: string) {
  if (row?.deleteTime) {
    const cacheId = String(row?.__cacheId ?? '');
    if (cacheId) await deleteClusterCacheItems([cacheId]);
    return;
  }
  const path = deletePathOf(row);
  if (!path) throw new Error('无法解析对象路径');
  await k8sDeletePath(clusterId, path);
}

/** 批量结果汇报（成功数 + 失败对象名）。 */
function reportBatch(ok: number, failed: string[], verb: string) {
  if (failed.length === 0) {
    ElMessage.success(`已${verb} ${ok} 个对象`);
    return;
  }
  ElMessage.warning(
    `成功 ${ok} 个，失败 ${failed.length} 个：${failed.join('、')}`,
  );
}

/** 批量删除（工具条「删除」：对勾选对象逐个删）。 */
async function batchDelete() {
  const rows = pickedRows();
  if (rows.length === 0) {
    ElMessage.warning('请先选择要删除的对象');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确定要删除选中的 ${rows.length} 个对象吗？`,
      '批量删除',
      { cancelButtonText: '取消', confirmButtonText: '删除', type: 'warning' },
    );
  } catch {
    return;
  }
  batchRunning.value = true;
  let ok = 0;
  const failed: string[] = [];
  for (const row of rows) {
    try {
      await deleteOne(
        row,
        String(row?.__clusterId ?? '') ||
          ctx.value.clusterId ||
          clusterStore.currentId,
      );
      ok += 1;
    } catch {
      failed.push(String(row?.name ?? ''));
    }
  }
  batchRunning.value = false;
  reportBatch(ok, failed, '删除');
  await loadItems(true);
}

/** 批量重启（对齐原版 DeploymentExpandedRow 的批量重启）。 */
async function batchRestart() {
  const rows = pickedRows();
  if (rows.length === 0) {
    ElMessage.warning('请先选择要重启的对象');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确定要重启选中的 ${rows.length} 个对象吗？`,
      '批量重启',
      { cancelButtonText: '取消', confirmButtonText: '重启' },
    );
  } catch {
    return;
  }
  batchRunning.value = true;
  let ok = 0;
  const failed: string[] = [];
  for (const row of rows) {
    try {
      await restartWorkload({
        cluster:
          String(row?.__clusterId ?? '') ||
          ctx.value.clusterId ||
          clusterStore.currentId,
        kind: ctx.value.resource,
        name: String(row?.name ?? ''),
        namespace: String(row?.namespace ?? ''),
      });
      ok += 1;
    } catch {
      failed.push(String(row?.name ?? ''));
    }
  }
  batchRunning.value = false;
  reportBatch(ok, failed, '重启');
  await loadItems(true);
}

/** 批量伸缩：给每个勾选的工作负载写入同一个副本数。 */
async function batchScale() {
  const rows = pickedRows();
  if (rows.length === 0) {
    ElMessage.warning('请先选择要伸缩的对象');
    return;
  }
  let input: string;
  try {
    const res: any = await ElMessageBox.prompt(
      '请输入目标副本数（将应用到所选的全部工作负载）',
      '批量伸缩',
      {
        cancelButtonText: '取消',
        confirmButtonText: '确定',
        inputErrorMessage: '请输入非负整数',
        inputPattern: /^\d+$/,
      },
    );
    input = String(res?.value ?? '').trim();
  } catch {
    return;
  }
  const replicas = Number(input);
  batchRunning.value = true;
  let ok = 0;
  const failed: string[] = [];
  for (const row of rows) {
    const raw = row?.__raw;
    if (!raw?.metadata?.name) {
      failed.push(String(row?.name ?? ''));
      continue;
    }
    try {
      const body = cleanBody(raw);
      body.spec = { ...body.spec, replicas };
      await k8sPutPath(
        String(row?.__clusterId ?? '') ||
          ctx.value.clusterId ||
          clusterStore.currentId,
        `${collectionPathOf(row)}/${encodeURIComponent(String(raw.metadata.name))}`,
        body,
      );
      ok += 1;
    } catch {
      failed.push(String(row?.name ?? ''));
    }
  }
  batchRunning.value = false;
  reportBatch(ok, failed, '伸缩');
  await loadItems(true);
}

/** 批量创建副本：原名 + `-copy`（保留原 selector / 模板）。 */
async function batchCopy() {
  const rows = pickedRows();
  if (rows.length === 0) {
    ElMessage.warning('请先选择要创建副本的对象');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确定要为选中的 ${rows.length} 个对象各创建一个副本吗？新对象名为「原名-copy」。`,
      '批量创建副本',
      { cancelButtonText: '取消', confirmButtonText: '创建' },
    );
  } catch {
    return;
  }
  batchRunning.value = true;
  let ok = 0;
  const failed: string[] = [];
  for (const row of rows) {
    const raw = row?.__raw;
    if (!raw?.metadata?.name) {
      failed.push(String(row?.name ?? ''));
      continue;
    }
    try {
      const body = cleanBody(raw);
      body.metadata.name = `${raw.metadata.name}-copy`;
      await k8sPostPath(
        String(row?.__clusterId ?? '') ||
          ctx.value.clusterId ||
          clusterStore.currentId,
        collectionPathOf(row),
        body,
      );
      ok += 1;
    } catch {
      failed.push(String(row?.name ?? ''));
    }
  }
  batchRunning.value = false;
  reportBatch(ok, failed, '创建副本');
  await loadItems(true);
}

/** 行级「YAML」：直接展示缓存里的完整对象（不额外打 apiserver）。 */
async function openYaml(row: any) {
  yamlVisible.value = true;
  yamlText.value = '';
  const raw = row?.__raw ?? null;
  if (!raw) {
    yamlText.value = '（缓存里没有该对象的完整内容）';
    return;
  }
  try {
    const yaml = await import('yaml');
    yamlText.value = yaml.stringify(raw);
  } catch {
    yamlText.value = JSON.stringify(raw, null, 2);
  }
}

/** 取某集群的名称空间（结果进缓存，供下拉 / 收窄文案 / 「新增」落点复用）。 */
async function loadNamespacesFor(clusterId: string): Promise<string[]> {
  try {
    const res: any = await k8sNamespaces(clusterId);
    const list = (res?.items ?? [])
      .map((it: any) => String(it?.metadata?.name ?? ''))
      .filter(Boolean);
    nsByCluster.value = { ...nsByCluster.value, [clusterId]: list };
    return list;
  } catch {
    nsByCluster.value = { ...nsByCluster.value, [clusterId]: [] };
    return [];
  }
}

/** 范围树预载完名称空间后回填（树是懒加载兜底，这里同步一份给父组件）。 */
function onNamespacesLoaded(map: Record<string, string[]>) {
  nsByCluster.value = { ...nsByCluster.value, ...map };
}

/**
 * 范围落盘（上游是 `router.replace({mode:'tree', scopes})` 写进 URL query）。
 *
 * ⚠️ 这里**不写 URL**：本仓实测 `router.replace` 改 query 会把列表页组件整体重挂
 * （onMounted 再跑一次 + immediate watch 再跑一次 ⇒ 一次选范围打 3 份列表请求、
 * 整棵范围树再预载一遍）。改成会话级持久化（sessionStorage），用户可见效果一致：
 * 刷新页面回到同一范围，同标签页内跨页保持。URL 里的 `?scopes=` 仍**读**（分享链接可用），
 * 只是不再回写 —— 与原版的两点差异已记入对比报告。
 */
function persistScope() {
  scopeStore.persist();
}

/**
 * 切换范围模式（上游 `f()`，逐条对齐）。
 *
 * 上游的关键行为有三条，缺一条用户就会觉得「切了模式什么都没了」：
 *  1. 多范围 → 单范围：把**多选首项**搬到单范围的两个下拉上（状态共用）；
 *  2. 原范围 > 1 项时给「已收窄为 X（原 N 项）」提示，并可「返回多范围」回去；
 *  3. 回来时多选桶原样保留 ⇒ 返多范围能恢复原勾选。
 */
function onScopeModeChange(mode: ScopeMode) {
  if (scopeMode.value === mode) return;
  if (mode === 'search') {
    const list = normalizeScopes(scopes.value);
    const first = firstScopeOf(list, namespaced.value);
    const count = countScopes(list);
    narrowed.value =
      count > 1
        ? {
            clusterId: first.clusterId,
            count,
            label: scopeLabelOf(first, clusterNameOf, namespaced.value),
            namespace: first.namespace,
          }
        : null;
    if (first.clusterId) {
      scopeStore.setSingleNode(first.clusterId, first.namespace || '*');
      void loadNamespacesFor(first.clusterId).then((list2) => {
        namespaceOptions.value = list2;
      });
    }
  } else {
    narrowed.value = null;
  }
  scopeMode.value = mode;
  pageNum.value = 1;
  selectedCount.value = 0;
  loadItems();
}

/** 多范围勾选变化（上游 `Ne()`：回第 1 页 + 落桶 + 写 URL）。 */
function onScopesChange(next: string[]) {
  scopes.value = normalizeScopes(next);
  narrowed.value = null;
  pageNum.value = 1;
  selectedCount.value = 0;
  persistScope();
  loadItems();
}

/** 单范围集群变化 ⇒ 名称空间下拉重取，并回到「全部」。 */
async function onScopeCluster(clusterId: string) {
  scopeStore.setSingleNode(clusterId, '*');
  narrowed.value = null;
  namespaceOptions.value = [];
  pageNum.value = 1;
  selectedCount.value = 0;
  if (clusterId) namespaceOptions.value = await loadNamespacesFor(clusterId);
  loadItems();
}

/** 单范围名称空间变化。 */
function onScopeNamespace(ns: string) {
  scopeStore.setSingleNode(singleCluster.value, ns);
  narrowed.value = null;
  pageNum.value = 1;
  selectedCount.value = 0;
  loadItems();
}

/** 收窄提示点「返回多范围」（上游 backToTree）。 */
function backToTree() {
  onScopeModeChange('tree');
}

/** 收窄提示关掉（上游 dismissNarrowed：只关提示，不动范围）。 */
function dismissNarrowed() {
  narrowed.value = null;
}

/** 单范围空态里的「选择集群」：跳到多范围树（比在下拉里翻列表快）。 */
function pickClusterFirst() {
  onScopeModeChange('tree');
  void nextTick(() => scopeTreeRef.value?.focusFilter?.());
}

/** 行级「创建副本」：原名 + `-copy`（与批量创建副本同语义）。 */
async function copyOne(row: any) {
  const raw = row?.__raw;
  if (!raw?.metadata?.name) {
    ElMessage.warning('缺少对象内容，无法创建副本');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确定要为 ${raw.metadata.name} 创建一个副本吗？新对象名为「${raw.metadata.name}-copy」。`,
      '创建副本',
      { cancelButtonText: '取消', confirmButtonText: '创建' },
    );
  } catch {
    return;
  }
  try {
    const body = cleanBody(raw);
    body.metadata.name = `${raw.metadata.name}-copy`;
    await k8sPostPath(
      String(row?.__clusterId ?? '') ||
        ctx.value.clusterId ||
        clusterStore.currentId,
      collectionPathOf(row),
      body,
    );
    ElMessage.success('已提交创建副本');
    await loadItems(true);
  } catch (error: any) {
    ElMessage.error(error?.message ?? '创建副本失败');
  }
}

/**
 * 「添加筛选」条件变化 ⇒ 客户端过滤当前页行（回第 1 页）。
 */
function onFilterConditionsChange(next: FilterConditions) {
  filterConditions.value = next;
  pageNum.value = 1;
  applyFilter();
}

/** 「重置」：清筛选表单（保留每页条数），并同步地址栏（原版实测 u6：`?pageSize=50` 保留）。 */
function onReset() {
  keyword.value = '';
  // 原版「重置」只清筛选表单：范围不动（见下方注释），筛选值回到默认。
  createTime.value = null;
  abnormalFirst.value = true;
  timeZone.value = guessTimeZone();
  // 重置只清关键字与名称空间限定，**不清范围**：范围是用户在左边树上选的，
  // 被「重置」一起清掉会让人以为选好的范围丢了（上游同样只重置筛选表单）。
  scopeStore.setSingleNode(singleCluster.value, '*');
  // 「重置」也要清掉「添加筛选」的条件（与原版「重置筛选表单」同口径）。
  filterConditions.value = emptyFilterConditions();
  syncListQuery();
  loadItems();
}

watch(
  () => [clusterStore.currentId, routePattern.value],
  () => {
    gridApi.setGridOptions({ columns: buildColumns() });
    loadItems();
  },
  { immediate: true },
);

/** 「完整列 / 精简列」切换只影响列，不重新取数（上游 index-DYdIBwaa.js 同款）。 */
watch(wideColumns, () => {
  applyFilter();
});

/** 打印列 / CRD 作用域晚到（异步）⇒ 列集要跟着重建，否则首屏少列。 */
watch([crdColumns, crScope], () => {
  gridApi.setGridOptions({ columns: buildColumns() });
});

onMounted(async () => {
  await clusterStore.load();
  if (!clusterStore.currentId) {
    await clusterStore.ensureClusterId();
  }
  // 范围恢复次序对齐上游 setup：URL `?scopes=` 优先，其次 `?clusterId=`；
  // 都没有就沿用全局 store 里的记忆（上游 treeActiveNodes 本来就是跨页的）。
  const fromQuery = parseScopeQuery(route.query.scopes, namespaced.value);
  if (fromQuery.length > 0) {
    scopes.value = fromQuery;
    const first = firstScopeOf(fromQuery, namespaced.value);
    scopeStore.setSingleNode(first.clusterId, first.namespace || '*');
  } else if (
    typeof route.query.clusterId === 'string' &&
    route.query.clusterId
  ) {
    // ⚠️ 与原版对齐（2026-12-13 现网取证）：
    // 原版只带 ?clusterId= 时，请求是 clusterIdNamespaces=<cid>（**裸集群 id**），
    // 名称空间级资源因此**首屏 0 行**（需在左侧范围卡勾选命名空间才出行）；
    // 复刻此前派生成 <cid>/* ⇒ 首屏直接给全量 121 行 ⇒ 首屏数据量与原版不同。
    // 两侧后端对裸 id 的语义实测一致（裸=0 行 / cid/*=121 / cid/default=1），
    // ⇒ 只需前端派生口径对齐。
    const cid = route.query.clusterId;
    const routeNs = namespaced.value ? String(directNamespace.value ?? '') : '';
    scopes.value = normalizeScopes(routeNs ? [`${cid}/${routeNs}`] : [cid]);
  } else if (!scopeReady.value && ctx.value.clusterId) {
    // 族 B（路径里带集群）⇒ 用路由参数派生初始范围。
    // ⚠️ 上游这个分支在页面包装层完成、产物里只看到 `?scopes=`/`?clusterId=` 两种恢复，
    //    路径派生属**推断**（不派生的话族 B 页面会因为「空范围不发请求」而永远空）。
    const routeNs = namespaced.value ? String(directNamespace.value ?? '') : '';
    if (scopeMode.value === 'search') {
      scopeStore.setSingleNode(ctx.value.clusterId, routeNs || '*');
    } else {
      // 同上：路径派生也用裸集群 id（原版口径），不擅自放大成 <cid>/*。
      scopes.value = normalizeScopes(
        routeNs ? [`${ctx.value.clusterId}/${routeNs}`] : [ctx.value.clusterId],
      );
    }
  }
  // 单范围要先把集群的名称空间下拉填上（否则下拉是空的）
  if (singleCluster.value && namespaceOptions.value.length === 0) {
    namespaceOptions.value = await loadNamespacesFor(singleCluster.value);
  }
  loadItems();
});
</script>

<template>
  <div class="k8s-resource kb-list main-box">
    <!-- 原版页头：.kb-page__title-row（标题在左，官方文档 / API 参考在右） -->
    <div class="kb-page">
      <div class="kb-page__title-row">
        <div class="kb-page__title-left">
          <IconifyIcon
            v-if="resourceTitleIcon"
            class="kb-page-title-icon"
            :height="20"
            :icon="resourceTitleIcon"
            :width="20"
          />
          <span class="kb-page__title">{{ resourceTitle }}</span>
        </div>
        <span class="kb-page__buttons">
          <el-link
            v-if="!isCrRoute"
            class="k8s-doc-link"
            :href="officialDocUrl(ctx.resource, ctx.version)"
            rel="noreferrer"
            target="_blank"
            type="info"
          >
            <AuthIcon name="link" :size="14" />
            官方文档
          </el-link>
          <el-link
            v-if="!isCrRoute"
            class="k8s-doc-link"
            :href="apiRefLink"
            rel="noreferrer"
            target="_blank"
            type="info"
          >
            <AuthIcon name="link" :size="14" />
            API 参考
          </el-link>
          <el-button
            circle
            data-testid="kb-list-share"
            title="复制当前页面链接"
            @click="copyPageLink"
          >
            <AuthIcon name="share" :size="14" />
          </el-button>
          <!-- 缓存状态（差异 D，原版实测指纹）：
               缓存族 = el-button--success + el-popover 缓存状态小表；
               直连族 = el-button--primary + tooltip「直接查询」，没有面板。 -->
          <el-popover
            v-if="!directList"
            placement="bottom-end"
            trigger="click"
            :width="760"
          >
            <template #reference>
              <el-button
                class="kb-cache-trigger"
                plain
                title="本列表的数据来自 KuBuddy 本地缓存"
                type="success"
              >
                <AuthIcon name="refresh" :size="14" />
                <span>缓存生效</span>
              </el-button>
            </template>
            <div class="kb-cache">
              <div class="kb-cache__head">{{ cachePanelHead }}</div>
              <div v-if="cachePanelMode" class="kb-cache__meta">
                <span class="kb-cache__mode-label">更新方式</span>
                <span class="kb-cache__mode-value">{{
                  cachePanelMode.label
                }}</span>
                <span class="kb-cache__lead">{{ cachePanelMode.lead }}</span>
              </div>
              <div v-if="cacheStatusRows.length > 0" class="kb-cache__summary">
                <span>{{ cachePanelSummary.clusters }}</span>
                <span>{{ cachePanelSummary.health }}</span>
                <span>{{ cachePanelSummary.objects }}</span>
                <span v-if="cachePanelSummary.lastFullSync">
                  最近首次全量同步 {{ cachePanelSummary.lastFullSync }}
                </span>
              </div>
              <el-table :data="cacheStatusRows" size="small">
                <el-table-column label="集群" min-width="294">
                  <template #default="{ row }">
                    <el-link
                      type="primary"
                      @click="openClusterSync(row.clusterId)"
                    >
                      {{ row.clusterName }}
                    </el-link>
                  </template>
                </el-table-column>
                <el-table-column align="right" label="已缓存对象" width="190">
                  <template #default="{ row }">
                    <span class="text-mono">{{ row.cachedCount }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="最近同步" width="130">
                  <template #default="{ row }">
                    <span>{{
                      row.lastUpdated ? relativeTime(row.lastUpdated) : ''
                    }}</span>
                  </template>
                </el-table-column>
                <el-table-column align="center" label="状态" width="120">
                  <template #default="{ row }">
                    <el-tag :type="statusTagType(row.statusTone)">
                      {{ row.status }}
                    </el-tag>
                  </template>
                </el-table-column>
              </el-table>
              <div v-if="cacheStatusRows.length === 0" class="kb-cache__empty">
                暂无集群缓存该资源类型
              </div>
              <div v-if="cacheStatusRows.length > 0" class="kb-cache__footer">
                点击集群名称可查看该集群的完整同步状态
              </div>
            </div>
          </el-popover>
          <!-- force-direct 页（namespaces）两个分支都不渲染（原版 !forceDirect 条件）。 -->
          <el-tooltip
            v-else-if="!forceDirect"
            content="该资源类型未启用缓存，列表数据直接来自 kubernetes apiServer（数据最新，但集群较多时较慢）"
            placement="bottom"
          >
            <el-button plain type="primary">直接查询</el-button>
          </el-tooltip>
        </span>
      </div>
      <KbScopeBar
        v-if="scopeMode === 'search'"
        :cluster-id="singleCluster"
        :clusters="clusterOptions"
        :mode="scopeMode"
        :namespace="namespace"
        :namespaces="namespaceOptions"
        :namespaced="namespaced"
        :narrowed-count="narrowed?.count ?? 0"
        :narrowed-label="narrowed?.label ?? ''"
        :scope-count="scopeCount"
        @back-to-tree="backToTree"
        @dismiss-narrowed="dismissNarrowed"
        @update:cluster-id="onScopeCluster"
        @update:mode="onScopeModeChange"
        @update:namespace="onScopeNamespace"
      />
      <div class="main-box__panes">
        <div v-if="scopeMode === 'tree'" class="card filter kb-list-filter">
          <KbScopeBar
            :cluster-id="singleCluster"
            :clusters="clusterOptions"
            :mode="scopeMode"
            :namespace="namespace"
            :namespaces="namespaceOptions"
            :namespaced="namespaced"
            :narrowed-count="narrowed?.count ?? 0"
            :narrowed-label="narrowed?.label ?? ''"
            :scope-count="scopeCount"
            variant="panel"
            @back-to-tree="backToTree"
            @dismiss-narrowed="dismissNarrowed"
            @update:cluster-id="onScopeCluster"
            @update:mode="onScopeModeChange"
            @update:namespace="onScopeNamespace"
          />
          <ScopeTree
            ref="scopeTreeRef"
            :checkable="!directList"
            :clusters="clusterOptions"
            :model-value="scopes"
            :namespaced="namespaced"
            :scope-count="scopeCount"
            :title="namespaced ? '集群/名称空间' : '集群'"
            @namespaces-loaded="onNamespacesLoaded"
            @update:model-value="onScopesChange"
          />
        </div>
        <section class="resource-pane table-box">
          <!--
          节点页「添加筛选」（原版 FilterBar-CBAJqDzA.js）：位置在筛选表单**上方**，
          结构 = 标题「筛选」+ 空态/条件标签 + 「添加筛选」下拉 + 右侧计数。
        -->
          <KbFilterBar
            v-if="isNodeResource"
            :conditions="filterConditions"
            :total="filteredRowCount"
            :unfiltered-total="unfilteredRowCount"
            @change="onFilterConditionsChange"
          />
          <!-- 筛选卡：原版**默认展开**（实测 display:block），由工具条圆角图标按钮收起/展开 -->
          <div v-show="filterOpen" class="card table-search kb-list__search">
            <el-form class="kb-search-form" label-width="auto" @submit.prevent>
              <el-form-item
                v-if="searchItemVisible('name')"
                label="名称"
                :style="{ order: searchOrder('name') }"
              >
                <el-input
                  v-model="keyword"
                  class="kb-search-name"
                  clearable
                  :placeholder="
                    cachedUi ? '名称（模糊匹配）' : '名称（精确匹配）'
                  "
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <!-- 「创建时间」：原版按 u.isCached（服务端 resourceCached）门控 —— 与
                 forceDirect 取数方式无关 ⇒ namespaces（force-direct 取数 + 缓存族 UI）
                 **也有**该字段（r9 原版 formLabels = [名称, 创建时间]）。
                 直连接口两侧都没有 createTimeStart/End（原版 Java GET /direct 只声明
                 name/ownerUid/labelSelector 等；复刻 listK8sObjectDirectly 同）⇒ 直连页
                 上这是不发参的空壳，与原版行为一致（原版前端传了 searchParams 也被
                 Spring 按未声明参数忽略）。 -->
              <el-form-item
                v-if="cachedUi && searchItemVisible('createTime')"
                label="创建时间"
                :style="{ order: searchOrder('createTime') }"
              >
                <el-date-picker
                  v-model="createTime"
                  class="kb-search-time"
                  type="datetimerange"
                  value-format="YYYY-MM-DD HH:mm:ss"
                  range-separator="至"
                  start-placeholder="开始时间"
                  end-placeholder="结束时间"
                  :default-time="CREATE_TIME_DEFAULT"
                />
              </el-form-item>
              <!--
              「存活对象」筛选项**已移除**：原版列表页没有这个字段（只有 events 页有
              「失效时间」项，见下）。
              活体实测（20 环境，Java 原版 v4.3.7.1）：
              节点页筛选表单 = 名称 / 创建时间 / 时区；工作负载页再加「异常负载优先显示」，
              全局共 4 项（收起态 2 项：名称 / 创建时间）。
              复刻此前是 5 项（多一个「存活对象」）⇒ 表单与原版逐项对不上。
              ⚠️ aliveType 本身仍保留在请求参数里（默认 alive，行为不变）；
              「已删除对象」的落点已找到 = 原版 events 页的「失效时间」项
              （存活/已失效 + 失效时间区间），见下方 KbDeleteTimePicker。
            -->
              <!-- 高级筛选区：原版点「展开」才出现（orig-expand2.json：formLabels 2 → 4） -->
              <!--
              原版口径（43 实测，2026-12-10）：开关显示「展开」（折叠态）时
              「时区」与「异常负载优先显示」**依旧可见** ⇒ 这两项不受该开关控制，
              开关只切换它自己收起的那部分。此前把这两项挂在 advancedOpen 上，
              导致列表页默认比原版少两项。
            -->
              <!-- 「时区」：原版只对**缓存族**给内容（u.isCached 才渲染选择器），
                 显隐受原版 ProTable 折叠口径控制（收起态只露前 cols−1 项，
                 点「展开」全显）—— 序号口径见 searchItemVisible 注释。 -->
              <el-form-item
                v-if="cachedUi && searchItemVisible('timeZone')"
                label="时区"
                :style="{ order: searchOrder('timeZone') }"
              >
                <div class="kb-search-zone">
                  <KbTimeZonePicker v-model="timeZone" />
                </div>
              </el-form-item>
              <el-form-item
                v-if="showAbnormalFirst && searchItemVisible('abnormal')"
                label="异常负载优先显示"
                label-width="140px"
                :style="{ order: searchOrder('abnormal') }"
              >
                <el-switch
                  v-model="abnormalFirst"
                  active-text="是"
                  inactive-text="否"
                />
              </el-form-item>
              <!-- 「失效时间」（原版 events 页 show-delete-time ⇒ 跨 2 列的搜索项）：
                 存活 / 已失效 单选 + 失效时间区间（选「存活」时区间禁用）。
                 后端参数 aliveType=dead + deleteTimeStart/End
                 （biz/service/cluster_cache_list.go:93）。 -->
              <el-form-item
                v-if="isEventsPage && searchItemVisible('deleteTime')"
                label="失效时间"
                label-width="140px"
                class="kb-search-delete-time"
                :style="{ order: searchOrder('deleteTime') }"
              >
                <KbDeleteTimePicker
                  v-model:alive-type="aliveType"
                  v-model:delete-time="deleteTimeRange"
                />
              </el-form-item>
              <!-- 「类型」（原版 events 页类型列 search.el='select' ⇒ 参数 column1） -->
              <el-form-item
                v-if="isEventsPage && searchItemVisible('type')"
                label="类型"
                :style="{ order: searchOrder('type') }"
              >
                <el-select
                  v-model="eventType"
                  class="kb-search-type"
                  clearable
                  filterable
                  placeholder="请选择"
                >
                  <el-option label="正常" value="Normal" />
                  <el-option label="警告" value="Warning" />
                </el-select>
              </el-form-item>
              <div class="operation" :style="{ order: 99 }">
                <el-button type="primary" @click="onSearch">
                  <AuthIcon name="search" :size="14" />
                  <span>查询</span>
                </el-button>
                <el-button @click="onReset">
                  <AuthIcon name="delete" :size="14" />
                  <span>重置</span>
                </el-button>
                <!-- 原版：el-button--primary is-link（class search-isOpen），
                   文案 展开 ↔ 合并；出现条件 = 搜索列数 ≥ cols[断点]
                   （原版 ProTable 口径，见 searchToggleVisible）。 -->
                <el-button
                  v-if="searchToggleVisible"
                  class="search-isOpen"
                  link
                  type="primary"
                  @click="advancedOpen = !advancedOpen"
                >
                  {{ advancedOpen ? '合并' : '展开' }}
                  <AuthIcon
                    class="kb-search-arrow"
                    :class="{ 'is-open': advancedOpen }"
                    name="arrowDown"
                    :size="14"
                  />
                </el-button>
              </div>
            </el-form>
          </div>
          <div class="card table-main">
            <div class="table-header">
              <div class="header-button-lf">
                <el-button v-if="canCreate" type="primary" @click="goCreate">
                  <AuthIcon name="plusCircle" :size="14" />
                  <span>新增</span>
                </el-button>
                <el-button
                  type="danger"
                  :disabled="selectedCount === 0"
                  :loading="batchRunning"
                  @click="batchDelete"
                >
                  <AuthIcon name="delete" :size="14" />
                  <span>删除</span>
                </el-button>
                <el-button
                  v-if="!NO_BATCH_COPY.has(ctx.resource)"
                  type="primary"
                  :disabled="selectedCount === 0"
                  :loading="batchRunning"
                  @click="batchCopy"
                >
                  批量创建副本
                </el-button>
                <!-- 批量打标签：原版只有节点页有（43 实测：删除 / 批量打标签 / 导出 CSV） -->
                <el-button
                  v-if="canBatchLabel"
                  :disabled="selectedCount === 0"
                  :loading="batchLabelRunning"
                  data-testid="btn-batch-label"
                  @click="openBatchLabel"
                >
                  <AuthIcon name="tag" :size="14" />
                  <span>批量打标签</span>
                </el-button>
                <!--
                导出入口（原版活体实测 2026-12-13）：
                  · 带 **Download（下载）图标**（ElIconDownload 的 path）；
                  · `data-testid="kb-list-export-csv"`；
                  · **当前页无数据且无已选行 ⇒ 禁用**（原版 tooltip「暂无可导出数据」）。
                原版所有资源页都有该按钮（`exportable` 默认 true），
                非 nodes/pods/deployments 的资源打开对话框用「表格当前列」。
              -->
                <el-button
                  data-testid="kb-list-export-csv"
                  :disabled="exportButtonDisabled"
                  @click="openExport"
                >
                  <AuthIcon name="download" :size="14" />
                  <span>导出 CSV</span>
                </el-button>
                <!--
                节点页的资源占用条（原版节点页**表头工具条内**的三条 el-progress，
                活体 DOM：.header-button-lf > .kb-table-info-group > .node-list-indicators
                + 文本「全集群口径」）⇒ 位置与口径都对齐原版。
              -->
                <NodeCapacityStrip
                  v-if="isNodeResource"
                  :cluster-ids="capacityClusterIds"
                />
                <el-button
                  v-if="WORKLOAD_RESOURCES.has(ctx.resource)"
                  type="warning"
                  :disabled="!batchable"
                  :loading="batchRunning"
                  @click="batchRestart"
                >
                  批量重启
                </el-button>
                <!--
                批量伸缩只对**有 replicas 的工作负载**渲染（对齐原版：daemonsets 页
                原版只有「批量重启」，没有「批量伸缩」—— 见 SCALABLE_RESOURCES 注释）。
              -->
                <el-button
                  v-if="SCALABLE_RESOURCES.has(ctx.resource)"
                  type="warning"
                  :disabled="!batchable"
                  :loading="batchRunning"
                  @click="batchScale"
                >
                  批量伸缩
                </el-button>
                <el-switch
                  v-if="showWideToggle"
                  v-model="wideColumns"
                  active-text="完整列"
                  inactive-text="精简列"
                />
              </div>
              <div class="header-button-ri">
                <span v-if="refreshRemaining > 0" class="refresh-repeat__count">
                  <span class="text-mono">{{ refreshRemaining }}</span>
                  <el-button circle plain type="warning" @click="stopRefresh">
                    <svg
                      viewBox="0 0 16 16"
                      width="12"
                      height="12"
                      aria-hidden="true"
                    >
                      <path
                        d="M4 4l8 8M12 4l-8 8"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                      />
                    </svg>
                  </el-button>
                </span>
                <el-select
                  v-model="refreshOption"
                  class="refresh-repeat__select"
                  placeholder="自动刷新"
                  style="width: 140px"
                >
                  <el-option
                    v-for="o in REFRESH_OPTIONS"
                    :key="o.value"
                    :label="o.label"
                    :value="o.value"
                  />
                </el-select>
                <el-button circle title="刷新" @click="reload">
                  <AuthIcon name="refresh" :size="14" />
                </el-button>
                <el-button
                  circle
                  data-testid="btn-column-settings"
                  title="列设置"
                  @click="openColumnDrawer"
                >
                  <AuthIcon name="operation" :size="14" />
                </el-button>
                <el-button
                  circle
                  data-testid="kb-table-search-toggle"
                  :title="filterOpen ? '收起筛选' : '展开筛选'"
                  @click="filterOpen = !filterOpen"
                >
                  <AuthIcon name="search" :size="14" />
                </el-button>
              </div>
            </div>
            <!-- 单范围没选集群 ⇒ 整块换成空态（上游把整张表换掉，连表头都不渲染） -->
            <div v-if="pickCluster" class="table-box__blank">
              <KbEmptyState
                compact
                description="单范围一次只查一个集群，选定后即可查看该范围内的对象。"
                title="请先选择一个集群"
              >
                <el-button type="primary" @click="pickClusterFirst">
                  选择集群
                </el-button>
              </KbEmptyState>
            </div>
            <Grid v-else v-loading="loading">
              <!--
            表格空态 —— 两行文案逐字取自上游 #empty 插槽：
            「当前范围内没有 {resource}」/「当前集群 / 名称空间筛选条件下没有资源。可以切换范围，或先创建对象。」
            范围为空时同样走这里（原版空范围不发明细请求，表体就是空的），
            只是额外给一个一键入口 —— 原版这里只有文案，用户会卡在空屏上。
          -->
              <template #empty>
                <KbEmptyState
                  :description="TABLE_EMPTY_DESC"
                  :title="tableEmptyTitle"
                />
              </template>
              <!--
              就绪列：原版是 el-tag--success + el-tag--dark + text-mono 的标签
              （20 环境实测 HTML：class="el-tag el-tag--success el-tag--default el-tag--dark text-mono"），
              不是纯文本。就绪 → success，未就绪 → danger。
            -->
              <!--
              状态列：原版是 KbStatusPill（20 环境实测 Running →
              class="kb-status-pill kb-status-pill--success kb-status-pill--sm text-mono"），
              不是纯文本。
            -->
              <template #phasePill="{ row }">
                <span
                  class="kb-status-pill kb-status-pill--sm text-mono"
                  :class="`kb-status-pill--${row.phaseTone || 'neutral'}`"
                >
                  {{ row.phase }}
                </span>
              </template>
              <!--
              原版标签形态（活体原版 2026-12-10 实测 + 原版产物 chunk 核对）：
              · PVC 状态：el-tag effect=dark（已绑定 success / 等待中 warning / 已丢失 danger）
              · NetworkPolicy 策略类型：el-tag effect=dark（双向·入站 primary / 出站 warning）
              · CRD 状态：el-tag effect=dark（已建立 success / 终止中 warning / 未建立 danger / 无状态条件 info）
              · CRD 作用范围：el-tag effect=dark（集群级 warning / 命名空间级 primary）
              · HPA 状态：el-tag effect=dark（正常 success / 已达副本上限 info / 状态待确认 warning / 异常 danger）
              · ConfigMap/Secret「不可修改」：el-tag（不可修改 warning dark / 可以修改 primary plain）
              · Secret「类型」：已知类型 el-tag effect=dark；未知类型是「typeUnknown」plain 标签 + 原始类型
            -->
              <!-- 内部 IP：原版每个地址一个 span（IPv4 / IPv6 并排）。 -->
              <template #internalIpTag="{ row }">
                <span>
                  <span
                    v-for="addr in row.internalIPList ?? []"
                    :key="addr"
                    class="text-mono"
                  >
                    {{ addr }}
                  </span>
                </span>
              </template>
              <!--
              PVC「容量」：原版是两段布局（次级色「请求 → 」+ 实际容量），
              不是一整串纯文本（活体实测 class="pvc-storage-cell"）。
            -->
              <template #pvcStorage="{ row }">
                <span
                  v-if="row.capacityRequest"
                  class="text-mono pvc-storage-cell"
                >
                  <span class="text-color-secondary"
                    >{{ row.capacityRequest }} →
                  </span>
                  <span>{{ row.capacityActual }}</span>
                </span>
                <span v-else class="text-mono">{{ row.capacity }}</span>
              </template>
              <template #phaseTag="{ row }">
                <el-tag
                  v-if="row.phaseTag"
                  class="text-mono"
                  effect="dark"
                  :type="row.phaseTag.tagType"
                >
                  {{ row.phaseTag.text }}
                </el-tag>
                <span v-else class="text-mono text-color-secondary">-</span>
              </template>
              <template #policyTypeTag="{ row }">
                <el-tag
                  v-if="row.policyTypeTag && row.policyTypeTag.text !== '-'"
                  class="text-mono"
                  effect="dark"
                  :type="row.policyTypeTag.tagType"
                >
                  {{ row.policyTypeTag.text }}
                </el-tag>
                <span v-else class="text-mono text-color-secondary">-</span>
              </template>
              <template #crdStatusTag="{ row }">
                <el-tag
                  v-if="row.crdStatusTag"
                  class="text-mono"
                  effect="dark"
                  :type="row.crdStatusTag.tagType"
                >
                  {{ row.crdStatusTag.text }}
                </el-tag>
                <span v-else class="text-mono text-color-secondary">-</span>
              </template>
              <template #crdScopeTag="{ row }">
                <el-tag
                  v-if="row.scope"
                  class="text-mono expand-strategy-tag"
                  effect="dark"
                  :type="row.scope === '集群级' ? 'warning' : 'primary'"
                >
                  {{ row.scope }}
                </el-tag>
                <span v-else class="text-mono text-color-secondary">-</span>
              </template>
              <template #immutableTag="{ row }">
                <el-tag
                  v-if="row.immutable === '不可修改'"
                  class="text-mono"
                  effect="dark"
                  type="warning"
                >
                  不可修改
                </el-tag>
                <el-tag v-else class="text-mono" effect="plain" type="primary">
                  可以修改
                </el-tag>
              </template>
              <template #secretTypeTag="{ row }">
                <!--
                未知类型：原版把 i18n **key 原文**「typeUnknown」渲染成 plain 标签，
                右边再并排原始 type（活体实测「typeUnknown helm.sh/release.v1」）。
              -->
                <div
                  v-if="row.secretTypeCell?.unknown"
                  class="secret-type-wrap"
                >
                  <el-tag
                    class="text-mono"
                    effect="plain"
                    size="small"
                    :type="row.secretTypeCell.tagType"
                  >
                    {{ row.secretTypeCell.text }}
                  </el-tag>
                  <span class="text-mono secret-type-raw">
                    {{ row.secretTypeCell.raw }}
                  </span>
                </div>
                <el-tag
                  v-else-if="row.secretTypeCell"
                  class="text-mono"
                  effect="dark"
                  :type="row.secretTypeCell.tagType"
                >
                  {{ row.secretTypeCell.text }}
                </el-tag>
              </template>
              <!-- HPA 副本列：原版是标签（伸缩中=primary，否则=success）。 -->
              <template #hpaReplicasTag="{ row }">
                <el-tag
                  class="text-mono"
                  effect="dark"
                  :type="row.hpaScaling ? 'primary' : 'success'"
                >
                  {{ row.replicasText }}
                </el-tag>
              </template>
              <!--
              HPA 状态：原版是 el-tooltip（placement=top, show-after=200）里包一个状态标签，
              提示内容逐条列 conditions（类型标签 + reason + message）。
            -->
              <template #hpaStatusTag="{ row }">
                <el-tooltip
                  v-if="row.hpaStatusTag"
                  effect="light"
                  placement="top"
                  :show-after="200"
                >
                  <template #content>
                    <div class="hpa-status-tooltip">
                      <div
                        v-for="condition in row.hpaConditions ?? []"
                        :key="condition.type"
                        class="hpa-tt-cond"
                      >
                        <div class="hpa-tt-row">
                          <el-tag
                            size="small"
                            :type="
                              condition.type === 'ScalingLimited'
                                ? condition.status === 'True'
                                  ? 'info'
                                  : 'success'
                                : condition.status === 'True'
                                  ? 'success'
                                  : 'danger'
                            "
                          >
                            {{ condition.type }}
                          </el-tag>
                          <span class="text-mono hpa-tt-reason">
                            {{ condition.reason || '-' }}
                          </span>
                        </div>
                        <div class="hpa-tt-msg">
                          {{ condition.message || '-' }}
                        </div>
                      </div>
                    </div>
                  </template>
                  <el-tag
                    class="text-mono"
                    effect="dark"
                    :type="row.hpaStatusTag.tagType"
                  >
                    {{ row.hpaStatusTag.text }}
                  </el-tag>
                </el-tooltip>
                <span v-else class="text-mono text-color-secondary">-</span>
              </template>
              <!--
              计数单元格：原版 0 用次级色（text-color-secondary），非 0 用常规文字色。
              （Secret 类型列的「数据条目」、ServiceAccount 的两个 Secret 计数同款）
            -->
              <template #countCell="{ column, row }">
                <span
                  v-if="String(row[column.field] ?? '') === '0'"
                  class="text-mono text-color-secondary"
                >
                  0
                </span>
                <span v-else class="text-mono">{{ row[column.field] }}</span>
              </template>
              <!--
              重启列：原版实测 15 (7 小时前)（warning 色）；次数为 0 时只显示 0（次级色）。
              时间取各容器最近一次重启（lastState.terminated.finishedAt）。
            -->
              <template #restartCell="{ row }">
                <span
                  class="restart-cell text-mono"
                  :class="Number(row.restarts) > 0 ? 'is-restarted' : 'is-zero'"
                >
                  {{ row.restartsText ?? row.restarts }}
                </span>
              </template>
              <template #ready="{ row }">
                <el-tooltip
                  v-if="readyCell(row)?.needAttention"
                  effect="light"
                  placement="top"
                  :show-after="200"
                >
                  <template #content>
                    <div :class="readyCell(row)?.tooltipClass">
                      <div
                        v-for="(item, idx) in readyCell(row)?.rows ?? []"
                        :key="idx"
                        class="tt-row"
                        :class="{ 'tt-warn': item.warn }"
                      >
                        <span>{{ item.label }}</span>
                        <span :class="readyRowValueClass(item)">
                          {{ item.value }}
                        </span>
                      </div>
                      <div
                        v-for="item in readyCell(row)?.conditions ?? []"
                        :key="item.type"
                        class="tt-cond"
                      >
                        <div class="tt-row">
                          <el-tag
                            size="small"
                            :type="
                              item.status === 'True' ? 'success' : 'danger'
                            "
                          >
                            {{ item.type }}
                          </el-tag>
                        </div>
                        <div class="tt-reason">{{ item.reason || '-' }}</div>
                        <div class="tt-msg">{{ item.message || '-' }}</div>
                      </div>
                      <div class="tt-tip">
                        {{ readyCell(row)?.commonCauses }}
                      </div>
                    </div>
                  </template>
                  <el-tag
                    class="text-mono"
                    :type="readyCell(row)?.type"
                    effect="dark"
                  >
                    {{ readyCell(row)?.text }}
                  </el-tag>
                </el-tooltip>
                <el-tag
                  v-else-if="readyCell(row)"
                  class="text-mono"
                  :type="readyCell(row)?.type"
                  effect="dark"
                >
                  {{ readyCell(row)?.text }}
                </el-tag>
                <el-tag
                  v-else
                  class="text-mono"
                  :type="isReady(row) ? 'success' : 'danger'"
                  effect="dark"
                >
                  {{ readyText(row) }}
                </el-tag>
              </template>

              <!--
              原版自适应可选列「镜像」：渲染**第一个容器**的镜像（el-tag
              type=info / effect=plain），容器数 > 1 时右侧追加「+N」
              （原版 multiImageMore 文案）；无容器时显示「-」。
              取证：原版 deployments / statefulsets / daemonsets 页 chunk。
            -->
              <template #imageTag="{ row }">
                <div class="kb-image-cell">
                  <el-tag
                    v-if="row.image"
                    class="text-mono"
                    effect="plain"
                    type="info"
                  >
                    {{ row.image }}
                  </el-tag>
                  <span v-else class="text-mono text-color-secondary"> - </span>
                  <span
                    v-if="Number(row.imageMore) > 0"
                    class="text-mono text-color-secondary"
                  >
                    +{{ row.imageMore }}
                  </span>
                </div>
              </template>

              <!--
              原版自适应可选列「策略」：Deployment 用 spec.strategy.type
              （Recreate=删除重建 / RollingUpdate=滚动更新），
              StatefulSet/DaemonSet 用 spec.updateStrategy.type
              （RollingUpdate=滚动更新 / OnDelete=删除更新）；
              原版按 tag 色区分（滚动更新=primary，其余=warning），其余显示「-」。
            -->
              <template #strategyTag="{ row }">
                <el-tag
                  v-if="row.strategy"
                  class="text-mono"
                  effect="dark"
                  :type="row.strategy === '滚动更新' ? 'primary' : 'warning'"
                >
                  {{ row.strategy }}
                </el-tag>
                <span v-else class="text-mono text-color-secondary"> - </span>
              </template>

              <!--
              原版自适应可选列「操作范围」：规则里出现过的 verb 去重后
              最多列 3 个，多余记「+N」（原版实测「get, list, watch +4」）。
            -->
              <template #verbScope="{ row }">
                <span v-if="row.verbScope" class="text-mono">
                  {{ row.verbScope }}
                </span>
                <span v-else class="text-mono text-color-secondary"> - </span>
              </template>
              <template #nameLink="{ row }">
                <!--
                原版名称单元格 = K8sObjectName（link 型 el-button + 中段省略；
                删除中给 spinner + danger + 删除线）—— 差异 C9 + C5。
                @click.stop 保住旧语义：点名称只跳详情，不冒泡到行（展开等行级事件）。
                ⚠️ link 取原版判据 hasDetailsPage（+get 权限）：无详情页的资源
                （事件 / CRD …）在原版是**纯文本**，此处不再无条件可点。
              -->
                <KbObjectName
                  :deleting="deleting === String(row?.name ?? '')"
                  :link="nameLinkEnabled"
                  :name="row.name"
                  @click.stop
                  @open="goDetail(row)"
                />
              </template>
              <!-- HPA「Reference」：原版单元格可点 ⇒ 跳被伸缩对象详情（B8）。 -->
              <template #referenceLink="{ row }">
                <!--
                原版该单元格是 button.el-button--primary.is-link（实测
                orig-dom-hpa / pages-orig：text「Deployment / release-public」），
                不是 <a> ⇒ 这里用 link 型 el-button 对齐。
              -->
                <el-button
                  v-if="referenceTarget(row)"
                  class="reference-link text-mono"
                  link
                  type="primary"
                  @click.stop="goReference(row)"
                >
                  {{ row.reference }}
                </el-button>
                <span v-else>{{ row.reference }}</span>
              </template>
              <!--
              events「关联对象」：原版（产物 index-SEIesUJP.js）是
              <el-tag size=small>{kind}</el-tag> + <el-link type=primary class=ml5>{name}</el-link>
              —— 两段紧邻（探针 innerText 读出来无分隔符），名称可点跳详情。
            -->
              <template #involvedObject="{ row }">
                <div
                  v-if="row.involvedKind || row.involvedName"
                  class="involved-cell"
                >
                  <el-tag size="small">{{ row.involvedKind || '-' }}</el-tag>
                  <el-link
                    class="involved-link"
                    type="primary"
                    @click.stop="goInvolvedObject(row)"
                  >
                    {{ row.involvedName || '-' }}
                  </el-link>
                </div>
                <span v-else class="text-mono text-color-secondary">-</span>
              </template>
              <!-- 行展开（B1）：原版每行「展开当前行」，内容按资源类型分面板渲染。 -->
              <template #expand="{ row }">
                <ResourceExpandedRow
                  :api-group="ctx.apiGroup"
                  :cluster-id="expandClusterId(row)"
                  :cluster-version="expandClusterVersion(row)"
                  :resource="ctx.resource"
                  :row="row"
                  @proxy="onExpandProxy"
                />
              </template>
              <template #cluster="{ row }">
                {{ row.clusterName }}
              </template>
              <!-- 角色：原版每个 node-role 一个 el-tag（primary / dark），innerText 以空格分隔 -->
              <template #roleTags="{ row }">
                <span class="role-tags">
                  <el-tag
                    v-for="r in row.roleTags ?? []"
                    :key="r"
                    :effect="r === 'control-plane' ? 'dark' : 'light'"
                    :type="r === 'control-plane' ? 'primary' : 'success'"
                    >{{ r }}</el-tag
                  >
                </span>
              </template>
              <template #latestUpdate="{ row }">
                {{ formatTime(row.latestUpdate) }}
              </template>
              <template #statusTone="{ row }">
                <span class="kb-status-pill" :class="`is-${row.statusTone}`">
                  {{ row.status }}
                </span>
              </template>
              <template #action="{ row }">
                <!--
                差异 C6：原版行内动作是 button.el-button.is-link，容器是 div.kb-op-actions
                （flex-wrap: wrap），间距来自 EP 的 .el-button + .el-button{margin-left:12px}
                ——不是容器上的 gap。这里改用 KbRowAction（el-button link + 内联 svg 图标），
                元素类型与间距来源都与原版同构（残差「动作间距」）。
              -->
                <div
                  class="kb-op-actions"
                  :class="{ 'kb-op-actions--compact': actionCompact }"
                >
                  <KbRowAction
                    :no-title="actionCompact"
                    v-if="ctx.resource === 'customresourcedefinitions'"
                    icon="list"
                    label="定制资源列表"
                    @click.stop="goCrList(row)"
                  />
                  <el-popover
                    v-if="
                      ctx.resource === 'services' &&
                      servicePorts(row).length > 0
                    "
                    placement="bottom"
                    trigger="click"
                    :width="260"
                  >
                    <template #reference>
                      <KbRowAction
                        :no-title="actionCompact"
                        icon="link"
                        label="访问"
                        type="success"
                        @click.stop
                      />
                    </template>
                    <div class="svc-proxy-port-list">
                      <div
                        v-for="p in servicePorts(row)"
                        :key="p.port"
                        class="svc-proxy-port-item"
                      >
                        <el-button
                          class="text-mono"
                          link
                          type="primary"
                          @click="openServiceProxy(row, p.port)"
                        >
                          {{ p.text }}
                        </el-button>
                      </div>
                    </div>
                  </el-popover>
                  <KbRowAction
                    :no-title="actionCompact"
                    v-if="LOGGABLE_RESOURCES.has(ctx.resource)"
                    icon="terminal"
                    label="日志/终端"
                    type="success"
                    @click.stop="openLogs(row)"
                  />
                  <KbRowAction
                    :no-title="actionCompact"
                    v-if="!NO_COPY.has(ctx.resource)"
                    icon="copy"
                    label="创建副本"
                    @click.stop="copyOne(row)"
                  />
                  <KbRowAction
                    :no-title="actionCompact"
                    v-if="!NO_EDIT.has(ctx.resource)"
                    icon="edit"
                    label="编辑"
                    @click.stop="goEdit(row)"
                  />
                  <KbRowAction
                    :no-title="actionCompact"
                    icon="document"
                    label="YAML"
                    @click.stop="openYaml(row)"
                  />
                  <KbRowAction
                    :no-title="actionCompact"
                    icon="delete"
                    label="删除"
                    type="danger"
                    :class="{
                      'is-deleting': deleting === String(row?.name ?? ''),
                    }"
                    @click.stop="removeRow(row)"
                  />
                </div>
              </template>
            </Grid>
            <!--
            直连族沿用原版 accumulate 口径：只显示「已加载 N 条」，还有游标就给「加载更多」。
            ⚠️ 条件不能加 `totalRows > 0`：原版在 **0 行**时也渲染「已加载 0 条」
              （2026-12-07 实测 /k8s/cr/application.kubesphere.io/applications 等 CR 页），
              而缓存族 0 行时渲染的是「共 0 条 20条/页」的 el-pagination —— 两族的空态文案不同。
          -->
            <div v-if="directList" class="table-pager table-pager--direct">
              <span class="table-pager__loaded">已加载 {{ totalRows }} 条</span>
              <el-button
                v-if="directToken"
                size="small"
                :loading="directLoadingMore"
                @click="loadMoreDirect"
              >
                加载更多
              </el-button>
            </div>
            <!-- 缓存族对齐原版：总数 0 时也渲染分页器（原版显示 Total 0，§5.14 差异 C） -->
            <div v-else class="table-pager">
              <el-pagination
                :current-page="pageNum"
                :page-size="pageSize"
                :page-sizes="LIST_PAGE_SIZES"
                :total="totalRows"
                background
                layout="total, sizes, prev, pager, next, jumper"
                @current-change="onPageChange"
                @size-change="onPageSizeChange"
              />
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- 批量打标签（原版节点页工具条）：每行 键=值，PATCH metadata.labels（合并语义） -->
    <el-dialog
      v-model="batchLabelVisible"
      title="批量打标签"
      width="520px"
      :close-on-click-modal="false"
    >
      <el-alert
        class="mb-3"
        :closable="false"
        type="info"
        title="每行一个「键=值」。提交后合并到所选对象的标签：同名键被覆盖，未提及的键保持原样。"
      />
      <el-input
        v-model="batchLabelText"
        type="textarea"
        :rows="6"
        placeholder="env=prod&NewLine;role=worker"
        data-testid="batch-label-input"
      />
      <template #footer>
        <el-button @click="batchLabelVisible = false"> 取消 </el-button>
        <el-button
          type="primary"
          :loading="batchLabelRunning"
          data-testid="batch-label-ok"
          @click="submitBatchLabel"
        >
          确定
        </el-button>
      </template>
    </el-dialog>

    <!-- 列设置抽屉（原版 ProTable 的 columnsState；勾选列，未勾选的列隐藏） -->
    <el-drawer
      v-model="columnDrawerOpen"
      direction="rtl"
      size="320px"
      title="列设置"
    >
      <el-checkbox-group v-model="drawerChecked">
        <div
          v-for="item in columnOptions"
          :key="item.field"
          class="column-option"
        >
          <el-checkbox :label="item.field">{{ item.label }}</el-checkbox>
        </div>
      </el-checkbox-group>
      <template #footer>
        <el-button @click="clearColumnDrawer"> 清空 </el-button>
        <el-button
          type="primary"
          data-testid="column-settings-apply"
          @click="applyColumnDrawer"
        >
          确定
        </el-button>
      </template>
    </el-drawer>

    <ExportCsvDialog
      v-model="exportVisible"
      :api-group="ctx.apiGroup"
      :cluster-id="ctx.clusterId || clusterStore.currentId"
      :filters="exportFilters"
      :namespaced="namespaced"
      :page-num="pageNum"
      :page-row-count="currentPageRowCount"
      :page-size="pageSize"
      :resource="ctx.resource"
      :resource-label="resourceTitle"
      :rows="currentPageRows"
      :extra-columns="exportExtraColumns"
      :scopes="exportScopes"
      :selected-count="selectedCount"
      :selected-ids="selectedRowIds"
      :selected-rows="selectedExportRows"
      :total-count="totalRows"
    />
    <el-dialog v-model="yamlVisible" title="YAML" width="720px">
      <pre class="yaml-body">{{ yamlText }}</pre>
    </el-dialog>
    <CreateResourceDialog ref="createDialogRef" @refresh="loadItems(true)" />
    <ServiceProxyDialog
      v-model="proxyVisible"
      :cluster-id="clusterIdOf(proxyRow)"
      :initial-port="proxyPort"
      :name="String(proxyRow?.name ?? '')"
      :namespace="String(proxyRow?.namespace ?? '')"
      resource="services"
    />
  </div>
</template>

<style scoped lang="scss">
/* 列设置抽屉里的每行（与集群列表同口径） */
.column-option {
  padding: 4px 0;
}

/*
 * 「就绪」标签的悬浮提示（#741，对齐原版 v4.3.7.3）。
 *
 * 原版三个工具类 deployment-tooltip / sts-tooltip / ds-tooltip 的规则完全一样，
 * 只是前缀不同（见原版 index-DpTMYF8x.css / index-C4KdsTRG.css）。
 */
.deployment-tooltip,
.sts-tooltip,
.ds-tooltip {
  max-width: 360px;
  font-size: var(--kb-font-size-xs);
  line-height: 1.5;
  color: var(--el-text-color-primary);
}

.deployment-tooltip .tt-row,
.sts-tooltip .tt-row,
.ds-tooltip .tt-row {
  display: flex;
  gap: 12px;
  justify-content: space-between;
  padding: 2px 0;
}

.deployment-tooltip .tt-warn,
.sts-tooltip .tt-warn,
.ds-tooltip .tt-warn {
  font-weight: 600;
  color: var(--el-color-warning);
}

.deployment-tooltip .tt-phase {
  font-weight: 600;
}

.deployment-tooltip .tt-cond,
.sts-tooltip .tt-cond,
.ds-tooltip .tt-cond {
  padding-top: 6px;
  margin-top: 6px;
  border-top: 1px dashed var(--el-border-color-lighter);
}

.deployment-tooltip .tt-reason,
.sts-tooltip .tt-reason,
.ds-tooltip .tt-reason {
  margin-top: 2px;
  color: var(--el-text-color-regular);
}

.deployment-tooltip .tt-msg,
.sts-tooltip .tt-msg,
.ds-tooltip .tt-msg {
  /* 原版写 word-break: break-word（stylelint 判为已废弃）；等价写法是
     overflow-wrap: break-word。 */
  margin-top: 2px;
  color: var(--el-text-color-secondary);
  overflow-wrap: break-word;
}

.deployment-tooltip .tt-tip,
.sts-tooltip .tt-tip,
.ds-tooltip .tt-tip {
  padding-top: 6px;
  margin-top: 8px;
  font-size: var(--kb-font-size-2xs);
  color: var(--el-text-color-secondary);
  border-top: 1px dashed var(--el-border-color-lighter);
}

/*
 * HPA 状态标签的悬浮提示（原版 hpa-status-tooltip）。
 */
.hpa-status-tooltip {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 360px;
}

.hpa-tt-cond {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.hpa-tt-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.hpa-tt-reason {
  font-size: 12px;
}

.hpa-tt-msg {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.k8s-resource {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: var(--kb-color-bg-base, #f6f7f9);
}

.cluster-pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 220px;
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.cluster-actions {
  display: flex;
  gap: 8px;
}

.pane-title {
  font-weight: 600;
}

.cluster-list {
  flex: 1;
  overflow: auto;
}

.cluster-item {
  padding: 6px 8px;
  cursor: pointer;
  border-radius: 4px;

  &.active {
    color: #2563eb;
    background: #eff6ff;
  }
}

.resource-pane {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: transparent;
}

.pane-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.name-input {
  max-width: 320px;
}

.ns-input {
  max-width: 200px;
}

.alive-select {
  width: 130px;
}

.row-action.disabled {
  color: var(--el-text-color-disabled);
  pointer-events: none;
}

.doc-links {
  display: flex;
  gap: 10px;
}

.doc-link {
  font-size: 13px;
  color: var(--el-color-primary);
}

.loaded {
  margin-left: auto;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

/*
 * 原版行内动作外层 flex 组（dist index-D03_FiXU.css 的 .kb-op-actions 逐字）—— 差异 C6。
 * 间距改由 column-gap 负责（--kb-space-3 = 12px），组内 .row-action 不再带 margin-right。
 */

/*
 * 行内动作容器（差异 C6）：对齐原版 div.flx-center.kb-op-actions（flex-wrap: wrap）。
 *
 * ⚠️ **不设 column-gap**：原版的间距来自 EP 的
 *    `.el-button + .el-button { margin-left: 12px }`（容器上没有 gap）⇒
 *    两侧同时设 gap 与 margin 会变成 24px。
 */
.kb-op-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
}

/*
 * 放不下时**换行**（原版 .kb-op-actions 是 flex-wrap: wrap），
 * 不让按钮被 flex 压扁（压扁会让相邻按钮重叠、间距出现负值）。
 */
.kb-op-actions > * {
  flex: none;
}

/*
 * 紧凑形态（对齐原版 .kb-op-actions--compact，原版 dist 的 CSS 逐字）：
 * 空间放不下时退化成纯图标按钮（文字 font-size:0 不可见），间距改 4px gap。
 */
.kb-op-actions--compact {
  gap: 4px;
}

.kb-op-actions--compact .el-button {
  padding-inline: 4px;
  font-size: 0;
}

.kb-op-actions--compact .el-button + .el-button {
  margin-left: 0;
}

/* 图标尺寸由 KbRowAction 组件自身固定（14px），紧凑形态下不会被 font-size:0 压没。 */

.kb-op-actions .el-button {
  margin-bottom: 0;
}

.row-action {
  color: var(--el-color-primary);
  cursor: pointer;
}

/**
 * 行内动作的语义配色 —— 对齐原版（2026-12-07 活体实测，把原版 170 个资源页的
 * 「动作标签 → el-button 类型」全量抽了一遍，规则只有三条）：
 *   · 删除            → el-button--danger（红）
 *   · 日志/终端 / 访问 → el-button--success（绿）
 *   · 其余（YAML / 编辑 / 创建副本 / 定制资源列表）→ el-button--primary（蓝）
 * 复刻此前把所有行内动作都渲染成主色蓝 ⇒ 删除也是蓝的，与原版不符。
 */
.row-action--success {
  color: var(--el-color-success);
}

.row-action--danger {
  color: var(--el-color-danger);
}

/* 删除中的行：原版按钮转 danger + 删除线（对齐 .kb-deleting-row 语义）。 */
.kb-op-actions .is-deleting {
  color: var(--el-color-danger);
  text-decoration: line-through;
  pointer-events: none;
}

/* 角色徽章组（原版：多个 el-tag 横向排列，标签之间留 4px） */
.role-tags {
  display: inline-flex;
  flex-wrap: nowrap;
  gap: 0;
}

.empty {
  padding: 24px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
}

/* HPA「Reference」可点单元格（B8）：原版是 button.el-button--primary.is-link + text-mono。 */
.reference-link {
  height: auto;
  padding: 0;
  font-family: var(--el-font-family-mono, monospace);
}

/* 单范围「请先选择一个集群」：替掉整张表，垂直居中在表格区域里 */
.table-box__blank {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 260px;
}

/**
 * events「关联对象」单元格。
 *
 * 原版（产物 index-SEIesUJP.js）：
 *   <div style="text-align:left">
 *     <el-tag size="small">{kind}</el-tag>
 *     <el-link class="ml5" type="primary">{name}</el-link>
 *   </div>
 * ⇒ 两段紧邻、名称与 kind 之间留 5px（`.ml5` = margin-left:5px，原版同名类）。
 */
.involved-cell {
  text-align: left;
}

.involved-link {
  margin-left: 5px;
}
</style>
