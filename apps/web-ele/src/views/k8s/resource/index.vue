<script setup lang="ts">
import type { CacheStatusItem } from './scope';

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

import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import {
  getCacheStatus,
  listClusterCache,
  unwrapList,
} from '#/api/core/cluster';
import {
  crdPrinterColumns,
  deleteClusterCacheItems,
} from '#/api/core/cluster-cache-ext';
import {
  k8sDeletePath,
  k8sList,
  k8sNamespaces,
  k8sPostPath,
  k8sPutPath,
} from '#/api/core/k8s';
import { restartWorkload } from '#/api/core/k8s-ops';
import { useClusterStore } from '#/store/cluster';
import { useMenuStore } from '#/store/menu';

import {
  apiRefUrl,
  columnsOf,
  officialDocUrl,
  RESOURCE_COLUMNS,
  toRow,
} from './columns';
import ExportCsvDialog from './components/ExportCsvDialog.vue';
import KbScopeBar from './components/KbScopeBar.vue';
import LabelKeyFilter from './components/LabelKeyFilter.vue';
import NodeShellDialog from './components/NodeShellDialog.vue';
import NodeSummaryBar from './components/NodeSummaryBar.vue';
import ScopeTree from './components/ScopeTree.vue';
import { isExportable } from './exportColumns';
import {
  fullApiVersion,
  objectDetailPath,
  resolveKindInfo,
  resolveResourceContext,
  routePatternOf,
  versionOnly,
} from './helpers';
import { createInflightGate } from './inflight';
import {
  buildPrinterColumns,
  fillPrinterCells,
  PRINTER_COLUMN_EXTRA,
} from './printerColumns';
import { buildScopeQuery, formatTime, groupRowsByCluster } from './scope';

import './styles/list.css';

defineOptions({ name: 'K8sResourceList' });

const route = useRoute();
const router = useRouter();
const clusterStore = useClusterStore();
const menuStore = useMenuStore();

const keyword = ref('');
/** 单范围名称空间（'*' = 全部）。多范围模式下不参与查询。 */
const namespace = ref('*');
const allRows = ref<Record<string, any>[]>([]);
const loading = ref(false);

/**
 * 服务端分页状态（每页条数对齐原版 pageSize=20）。
 *
 * 此前一次拉 1000 条：密文这类「单对象很大」的资源单次载荷 8.78 MB
 * （69 个 Secret 全量 data），请求在慢链路上被丢弃 ⇒ 页面落到「已加载 0 条」
 * 且等 120 秒仍是空。改服务端分页后同样一页降到 1.7 MB 以内（2026-12-04 实测）。
 */
const PAGE_SIZE = 20;
const pageNum = ref(1);
const pageSize = ref(PAGE_SIZE);
/** 服务端返回的总条数（分页器据此渲染页数）。 */
const totalRows = ref(0);
/** 直连 apiserver 兜底得到的整份列表（缓存里没有该资源时用，翻页复用不重复拉）。 */
const directRows = ref<Record<string, any>[]>([]);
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
  ]),
);

/** 范围模式：多范围（多选集群/名称空间树）/ 单范围（集群 + 名称空间）。 */
const scopeMode = ref<'search' | 'tree'>('tree');
/** 多范围选中的范围（`cid/*` 整集群 / `cid/ns` 具体名称空间）。 */
const scopes = ref<string[]>([]);
/** 单范围的集群。 */
const singleCluster = ref('');
/** 名称空间下拉候选（随单范围集群变化）。 */
const namespaceOptions = ref<string[]>([]);
/** 展开 = 按集群分组视图（原版工具条的「展开」）。 */
const grouped = ref(false);
/** 分组视图的每集群同步状态（cache-status）。 */
const cacheStatusItems = ref<CacheStatusItem[]>([]);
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
/** CRD 打印列原始数据（crd-printer-columns 的返回）。 */
const crdColumns = ref<CrdPrinterColumn[]>([]);
/** 是否显示 priority > 0 的打印列（上游「完整列 / 精简列」开关）。 */
const wideColumns = ref(false);
/** 后端权威的 kind 信息（命名空间级兜底 / API 参考版本 / 删除路径）。 */
const resolvedKind = ref<ClusterKindInfo | null>(null);
/** 正在删除的行（防重复点击）。 */
const deleting = ref('');

/** 导出 CSV 弹窗（对齐上游 v4.3.7.1 的 ExportCsvDialog）。 */
const exportVisible = ref(false);
/** 标签筛选（kubectl -l 语法），由 LabelKeyFilter 上抛。 */
const labelSelector = ref('');
/** 节点 Shell 对话框（仅节点资源可用）。 */
const nodeShellVisible = ref(false);
const nodeShellNodeName = ref('');

/** 打开节点 Shell。 */
function openNodeShell(row: any) {
  // 表格行是 toRow() 的扁平行，原始 K8s 对象在 __raw 里
  // （metadata.name 不在扁平行上 ⇒ 直接读 metadata.name 会拿到空串）。
  const raw = row?.__raw ?? row;
  nodeShellNodeName.value = String(raw?.metadata?.name ?? row?.name ?? '');
  nodeShellVisible.value = true;
}

/** 路由 ⇒ 资源定位（族 A / 族 B 通用）。 */
const ctx = computed(() => resolveResourceContext(route));

/** 路由 pattern（族 B 的路径参数在 pattern 里是占位符）。 */
const routePattern = computed(() => routePatternOf(route));

/** 当前路径对应的菜单节点（取标题与 auth.scopeType）。 */
const currentMenuNode = computed(() => {
  const pattern = routePattern.value;
  let hit: any = null;
  const walk = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      if (hit) return;
      if (n.path === pattern) {
        hit = n;
        return;
      }
      walk(n.children ?? []);
    }
  };
  walk(menuStore.menus ?? []);
  return hit;
});

/**
 * 该资源是否命名空间级（决定 cluster-cache 的 namespaced 参数）。
 *
 * 取值优先级（逐级兜底，都是真相源）：
 *   ① 菜单节点的 auth.scopeType（后端菜单生成时按资源类型判定，最权威）；
 *   ② resource-name-to-kind 的 namespaced（上游 k8sList-BThXqX87.js 同口径）；
 *   ③ 路由里带了 namespace ⇒ 命名空间级；
 *   ④ 都没有 ⇒ 集群级。
 */
const namespaced = computed(() => {
  const scopeType = currentMenuNode.value?.auth?.scopeType;
  if (scopeType === 'namespace') return true;
  if (scopeType === 'cluster') return false;
  if (resolvedKind.value) return resolvedKind.value.namespaced;
  return ctx.value.namespace !== '';
});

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

/** 该资源是否未在描述表登记（未登记 ⇒ 视为 CRD 实例，走后端打印列）。 */
const isCustomResource = computed(
  () => !Object.hasOwn(RESOURCE_COLUMNS, ctx.value.resource),
);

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

/** 没有详情页的资源不摆「查看」列。 */
const hasDetailsPage = computed(
  () => currentMenuNode.value?.meta?.hasDetailsPage !== false,
);

/** 当前资源是否支持 CSV 导出（首版仅 nodes / pods / deployments）。 */
const exportable = computed(() =>
  isExportable(ctx.value.apiGroup, ctx.value.resource),
);

/** 是否节点资源（节点汇总条 + 标签键补全只对 nodes 生效）。 */
const isNodeResource = computed(
  () => ctx.value.apiGroup === '' && ctx.value.resource === 'nodes',
);

/** 导出用的筛选条件（与列表请求同名同义）。 */
const exportFilters = computed(() => ({
  labelSelector: labelSelector.value || undefined,
  name: keyword.value.trim() || undefined,
}));

/** 导出范围（当前集群；命名空间级资源带上命名空间）。 */
const exportScopes = computed(() => {
  const id = ctx.value.clusterId || clusterStore.currentId;
  if (!id) return [];
  return namespaced.value && namespace.value
    ? [`¤{id}/¤{namespace.value}`]
    : [id];
});

/** 资源中文名（菜单节点标题，如「配置字典」）⇒ 「新增配置字典」。 */
const resourceTitle = computed(() => {
  const title = currentMenuNode.value?.meta?.title;
  if (title && !/^K8s/i.test(String(title))) return String(title);
  return ctx.value.resource;
});

/** 「API 参考」链接（族 A 的 version 取路由版本，缺省 v1）。 */
const apiRefLink = computed(() =>
  apiRefUrl(effectiveApiVersion.value, ctx.value.resource),
);

/**
 * 列定义 = 逐资源列 +（已删除态）删除时间 + CRD 打印列 + 操作列。
 *
 * CRD 打印列只在「未登记资源」上出现（见 isCustomResource + loadPrinterColumns）。
 */
function buildColumns() {
  // 分组视图：列集合完全换掉（对齐原版折叠态的四列）
  if (grouped.value) {
    return [
      { field: 'clusterName', minWidth: 200, title: '集群' },
      { field: 'cachedCount', title: '已缓存对象数', width: 140 },
      {
        field: 'latestUpdate',
        slots: { default: 'latestUpdate' },
        title: '最近更新',
        width: 200,
      },
      {
        field: 'status',
        slots: { default: 'statusTone' },
        title: '状态',
        width: 120,
      },
    ];
  }
  const cols: Record<string, any>[] = [
    { field: '__check', title: '', type: 'checkbox', width: 44 },
  ];
  const base: Record<string, any>[] = columnsOf(ctx.value.resource).map(
    (c) => ({
      ...c,
    }),
  );
  // 原版列表的「集群」列排在名称之后（缓存可能来自多个集群）
  base.splice(Math.min(1, base.length), 0, {
    field: 'clusterName',
    title: '集群',
    width: 180,
  });
  cols.push(...base);
  if (aliveType.value === 'dead') {
    cols.push({ field: 'deleteTime', title: '删除时间', width: 180 });
  }
  for (const def of printerColumnDefs.value) {
    cols.push({
      field: def.field,
      title: def.title,
      ...PRINTER_COLUMN_EXTRA,
      ...(def.titleHelp ? { titleHelp: def.titleHelp } : {}),
    });
  }
  cols.push({
    field: 'action',
    slots: { default: 'action' },
    title: '操作',
    width: 220,
  });
  return cols;
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  // 勾选事件放在顶层（vben 的 VxeGridProps.gridEvents），不在 gridOptions 里
  gridEvents: {
    checkboxAll: () => syncSelection(),
    checkboxChange: () => syncSelection(),
    // 页面接管 pageChange ⇒ 适配层按「服务端分页」处理（数据就是当前页，total 由页面给）。
    pageChange: (params: any) => {
      pageNum.value = Number(params?.currentPage) || 1;
      pageSize.value = Number(params?.pageSize) || PAGE_SIZE;
      void loadItems();
    },
  },
  gridOptions: {
    checkboxConfig: { reserve: true },
    columns: buildColumns(),
    data: [],
    height: 'auto',
    keepSource: true,
    pagerConfig: {
      pageSize: PAGE_SIZE,
      // 不再提供 100 条/页：密文这类「单对象很大」的资源 100 条一页约 12 MB，
      // 正是本次要修掉的「一次拉太多」形态（原版服务端分页每页 20 条）。
      pageSizes: [10, 20, 50],
    },
  },
});

const clusters = computed(() => clusterStore.clusters);

/** 范围栏/树用的集群候选（id = uid，name = 集群显示名）。 */
const clusterOptions = computed(() =>
  (clusters.value ?? []).map((c: any) => ({
    id: String(c?.metadata?.uid ?? c?.uid ?? ''),
    name: String(c?.metadata?.name ?? c?.metadata?.uid ?? ''),
  })),
);

/** 当前生效的范围参数（多范围没选任何项时回落到路由/当前集群）。 */
const activeScopeQuery = computed(() => {
  const query = buildScopeQuery({
    clusterId: singleCluster.value || ctx.value.clusterId,
    mode: scopeMode.value,
    namespace: namespace.value,
    scopes: scopes.value,
  });
  if (query.clusterId || query.clusterIdNamespaces) return query;
  const fallback = ctx.value.clusterId || clusterStore.currentId;
  return fallback ? { clusterId: fallback } : {};
});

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
    activeScopeQuery.value,
  ]),
);
let lastQueryKey = '';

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
  if (grouped.value) {
    // 分组视图（原版「展开」列的折叠态）：按集群聚合，列也换成
    // 集群 / 已缓存对象数 / 最近更新 / 状态。
    const groupedRows = groupRowsByCluster({
      clusterNameOf,
      rows,
      statusItems: cacheStatusItems.value,
    });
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
    return;
  }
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
}

/** 标签筛选变化 ⇒ 重刷表格。 */
function onLabelChange(selector: string) {
  labelSelector.value = selector;
  applyFilter();
}

/**
 * 拉取资源列表：先走集群缓存，缓存没有再直连 apiserver。
 *
 * @param force 增删改之后的强制重取（跳过在飞去重）。
 */
async function loadItems(force = false) {
  const id =
    ctx.value.clusterId ||
    clusterStore.currentId ||
    (await clusterStore.ensureClusterId());
  // 取数上下文变了 ⇒ 回第 1 页，避免「第 3 页 + 新筛选」这种页码与请求不一致
  if (queryKey.value !== lastQueryKey) {
    lastQueryKey = queryKey.value;
    pageNum.value = 1;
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
}

/** 单次取数：列表 + 缓存空时的直连兜底（由 loadItems 在飞去重后调用）。 */
async function fetchList(id: string, seq: number) {
  if (!id || !ctx.value.resource) {
    allRows.value = [];
    applyFilter();
    return;
  }
  // 权威 kind 信息（命名空间级兜底 / API 参考版本 / 删除路径）
  resolvedKind.value = await resolveKindInfo(
    id,
    ctx.value.apiGroup,
    ctx.value.resource,
  );
  // CRD 打印列只在未登记资源上取
  await loadPrinterColumns(id);

  loading.value = true;
  // 分组视图要的每集群同步状态（cache-status），与数据并行取
  const statusTask = loadCacheStatus(ctx.value.apiGroup, ctx.value.resource);
  try {
    let rows: Record<string, any>[] = [];
    let total = 0;
    try {
      const res: any = await listClusterCache({
        aliveType: aliveType.value,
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
        orderBy: 'name',
        resource: ctx.value.resource,
        ...activeScopeQuery.value,
      });
      total = Number(res?.total ?? res?.data?.total ?? 0);
      // 缓存里有数据 ⇒ 兜底列表作废（否则翻页还会串用上一份直连结果）
      directRows.value = [];
      rows = unwrapList(res).map((it: any) => {
        const row = toRow(it?.data ?? it, it?.clusterName || clusterNameOf(id));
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
 * 取 CRD 打印列（crd-printer-columns）。
 *
 * 上游 index-DYdIBwaa.js 是「CRD 资源列表页」整页专用；复刻端是「一套通用页」，
 * ⇒ 用「是否在 columns.ts 登记过」区分：未登记即视为 CRD 实例，走后端打印列。
 * 内置资源不请求（既省一次请求，也避免内置列与打印列重复）。
 */
async function loadPrinterColumns(clusterId: string) {
  crdColumns.value = [];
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

/** 切换存活状态 ⇒ 重取列表（列也跟着变）。 */
function onAliveChange() {
  loadItems();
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

/** 「新增XXX」⇒ 通用新建页（按资源类型拼出 create 路由）。 */
function goCreate() {
  const base = routePattern.value.replace(/\/$/, '');
  router.push(`${base}/create`).catch(() => undefined);
}

/** 取当前资源在各集群的缓存同步状态（分组视图的「最近更新 / 状态」）。 */
async function loadCacheStatus(apiGroup: string, resource: string) {
  if (!resource) {
    cacheStatusItems.value = [];
    return;
  }
  try {
    const res: any = await getCacheStatus({ apiGroup, resource });
    cacheStatusItems.value = (res?.items ?? []) as CacheStatusItem[];
  } catch {
    cacheStatusItems.value = [];
  }
}

/** 就绪文案（原版「就绪」列：ready/replicas）。 */
function readyText(row: any): string {
  return `${row?.readyReplicas ?? 0}/${row?.replicas ?? 0}`;
}

/** 就绪判定（决定「就绪」列的强调色）。 */
function isReady(row: any): boolean {
  const ready = Number(row?.readyReplicas ?? 0);
  const total = Number(row?.replicas ?? 0);
  return total > 0 && ready >= total;
}

/** 「查询」：按当前筛选与范围重新取数。 */
function reload() {
  loadItems(true);
}

/** 「展开」：在「按集群分组」与「对象明细」两种视图间切换。 */
function toggleGrouped() {
  grouped.value = !grouped.value;
  applyFilter();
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

/** 工作负载类资源才支持批量重启 / 伸缩 / 创建副本（对齐原版行级能力）。 */
const WORKLOAD_RESOURCES = new Set([
  'daemonsets',
  'deployments',
  'statefulsets',
]);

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
  const meta = body.metadata ?? (body.metadata = {});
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

/** 切换范围模式：多范围 ⇄ 单范围（切换后按新范围重新取数）。 */
function onScopeModeChange(mode: 'search' | 'tree') {
  scopeMode.value = mode;
  selectedCount.value = 0;
  loadItems();
}

/** 多范围勾选变化（范围栏/树的 update:modelValue）。 */
function onScopesChange(next: string[]) {
  scopes.value = next;
  selectedCount.value = 0;
  loadItems();
}

/** 单范围集群变化 ⇒ 名称空间下拉重取，并回到「全部」。 */
async function onScopeCluster(cid: string) {
  singleCluster.value = cid;
  namespace.value = '*';
  namespaceOptions.value = [];
  selectedCount.value = 0;
  if (cid) {
    try {
      const res: any = await k8sNamespaces(cid);
      namespaceOptions.value = (res?.items ?? [])
        .map((it: any) => String(it?.metadata?.name ?? ''))
        .filter(Boolean);
    } catch {
      namespaceOptions.value = [];
    }
  }
  loadItems();
}

/** 单范围名称空间变化。 */
function onScopeNamespace(ns: string) {
  namespace.value = ns;
  selectedCount.value = 0;
  loadItems();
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

function onReset() {
  keyword.value = '';
  namespace.value = '*';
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

onMounted(async () => {
  await clusterStore.load();
  if (!clusterStore.currentId) {
    await clusterStore.ensureClusterId();
  }
  singleCluster.value = ctx.value.clusterId || clusterStore.currentId;
  loadItems();
});
</script>

<template>
  <div class="k8s-resource kb-list main-box">
    <KbScopeBar
      v-if="scopeMode === 'search'"
      :cluster-id="singleCluster || ctx.clusterId"
      :clusters="clusterOptions"
      :mode="scopeMode"
      :namespace="namespace"
      :namespaces="namespaceOptions"
      :namespaced="namespaced"
      :scope-count="scopes.length"
      @update:cluster-id="onScopeCluster"
      @update:mode="onScopeModeChange"
      @update:namespace="onScopeNamespace"
    />
    <div class="main-box__panes">
      <div v-if="scopeMode === 'tree'" class="card filter kb-list-filter">
        <KbScopeBar
          :cluster-id="singleCluster || ctx.clusterId"
          :clusters="clusterOptions"
          :mode="scopeMode"
          :namespace="namespace"
          :namespaces="namespaceOptions"
          :namespaced="namespaced"
          :scope-count="scopes.length"
          variant="panel"
          @update:cluster-id="onScopeCluster"
          @update:mode="onScopeModeChange"
          @update:namespace="onScopeNamespace"
        />
        <div class="filter__title-row mb10 text-color-secondary">
          {{ namespaced ? '集群/名称空间' : '集群' }}
        </div>
        <ScopeTree
          :clusters="clusterOptions"
          :model-value="scopes"
          :namespaced="namespaced"
          @update:model-value="onScopesChange"
        />
      </div>
      <section class="resource-pane table-box">
        <div class="card table-search kb-list__search">
          <span class="name-label">名称:</span>
          <el-input
            v-model="keyword"
            class="name-input"
            clearable
            placeholder="请输入名称"
            @keyup.enter="reload"
          />
          <el-select
            v-model="aliveType"
            class="alive-select"
            @change="onAliveChange"
          >
            <el-option label="存活对象" value="alive" />
            <el-option label="已删除对象" value="dead" />
          </el-select>
          <el-button size="small" type="primary" @click="reload">
            查询
          </el-button>
          <el-button size="small" @click="onReset">重置</el-button>
          <el-button size="small" @click="toggleGrouped">
            {{ grouped ? '收起' : '展开' }}
          </el-button>
        </div>
        <div class="card table-main kb-list__toolbar">
          <button
            class="kb-cache-pill"
            title="本列表的数据来自 Kuboard 本地缓存"
            type="button"
          >
            缓存生效
          </button>
          <el-button size="small" type="success" @click="goCreate">
            新增
          </el-button>
          <el-button
            size="small"
            :disabled="selectedCount === 0"
            :loading="batchRunning"
            @click="batchDelete"
          >
            删除
          </el-button>
          <el-button
            size="small"
            :disabled="!batchable"
            :loading="batchRunning"
            @click="batchCopy"
          >
            批量创建副本
          </el-button>
          <el-button
            v-if="exportable"
            size="small"
            @click="exportVisible = true"
          >
            导出 CSV
          </el-button>
          <el-button
            size="small"
            :disabled="!batchable"
            :loading="batchRunning"
            @click="batchRestart"
          >
            批量重启
          </el-button>
          <el-button
            size="small"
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
          <LabelKeyFilter
            v-if="isNodeResource"
            api-group=""
            :cluster-id="ctx.clusterId || clusterStore.currentId"
            :namespaced="false"
            resource="nodes"
            @change="onLabelChange"
          />
          <span class="doc-links">
            <a
              class="doc-link"
              :href="apiRefLink"
              target="_blank"
              rel="noreferrer"
              >API 参考</a
            >
            <a
              class="doc-link"
              :href="officialDocUrl(ctx.resource, ctx.version)"
              target="_blank"
              rel="noreferrer"
              >官方文档</a
            >
          </span>
          <span class="loaded">已加载 {{ totalRows }} 条</span>
        </div>
        <NodeSummaryBar
          v-if="isNodeResource"
          :cluster-id="ctx.clusterId || clusterStore.currentId"
        />
        <Grid v-loading="loading">
          <template #ready="{ row }">
            <span class="ready-cell" :class="{ 'is-bad': !isReady(row) }">
              {{ readyText(row) }}
            </span>
          </template>
          <template #cluster="{ row }">
            {{ row.clusterName }}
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
            <a
              v-if="WORKLOAD_RESOURCES.has(ctx.resource)"
              class="row-action"
              @click.stop="copyOne(row)"
              >创建副本</a
            >
            <a class="row-action" @click.stop="goEdit(row)">编辑</a>
            <a
              v-if="batchable || WORKLOAD_RESOURCES.has(ctx.resource)"
              class="row-action"
              @click.stop="openYaml(row)"
              >YAML</a
            >
            <a
              class="row-action"
              :class="{ disabled: deleting === String(row?.name ?? '') }"
              @click.stop="removeRow(row)"
              >删除</a
            >
            <a
              v-if="hasDetailsPage"
              class="row-action"
              @click.stop="goDetail(row)"
              >查看</a
            >
            <a
              v-if="isNodeResource"
              class="row-action"
              @click.stop="openNodeShell(row)"
              >Shell</a
            >
          </template>
        </Grid>
      </section>
    </div>

    <ExportCsvDialog
      v-model="exportVisible"
      :api-group="ctx.apiGroup"
      :cluster-id="ctx.clusterId || clusterStore.currentId"
      :filters="exportFilters"
      :namespaced="namespaced"
      :resource="ctx.resource"
      :resource-label="resourceTitle"
      :scopes="exportScopes"
    />
    <el-dialog v-model="yamlVisible" title="YAML" width="720px">
      <pre class="yaml-body">{{ yamlText }}</pre>
    </el-dialog>
    <NodeShellDialog
      v-model="nodeShellVisible"
      :cluster-id="ctx.clusterId || clusterStore.currentId"
      :node-name="nodeShellNodeName"
    />
  </div>
</template>

<style scoped lang="scss">
.k8s-resource {
  display: flex;
  flex-direction: column;
  height: 100%;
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
  background: var(--el-bg-color);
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

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.empty {
  padding: 24px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
}
</style>
