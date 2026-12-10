<script setup lang="ts">
import type { ClusterRow } from './helpers';

/**
 * Kubernetes 集群列表。
 *
 * 列口径 / 状态文案 / 展开详情对齐原版 Kuboard v4.3.7.1（2026-12-03）：
 *   - 列：编号 / 集群名称 / 描述 / 集群版本 / 导入方式 / 导入状态 / 集群状态 / 创建时间 / 操作
 *   - 状态用中文标签，文案与配色逐字取自原版 bundle 的 KuboardCluster*EnumWrapper
 *     （见 ./helpers.ts 顶部的取证说明）
 *   - 创建时间显示相对时间，排序仍按真实时间戳
 *   - 行可展开出「集群信息」卡片（4 列栅格，字段与顺序同原版）
 *   - 操作列只有「编辑」「查看」（实测原版 /cluster/clusters 首行操作单元格 = `编辑|查看`；
 *     复刻曾多一个「证书」入口，已删除 —— 上游该版本的集群列表行没有该动作）
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusters } from '#/api/core/cluster';
import AuthIcon from '#/components/AuthIcon.vue';
import KbRowAction from '#/components/KbRowAction.vue';
import { patchVxeA11y, watchSortStates } from '#/utils/vxe-a11y';

import { createdAtBounds, filterClusterRows } from './filters';
import {
  ageText,
  HEALTH_STATUS_MAP,
  healthStatusOf,
  IMPORT_STATUS_MAP,
  IMPORT_TYPE_TEXT,
  importStatusOf,
  importTypeText,
  infoItems,
  toRow,
} from './helpers';

defineOptions({ name: 'ClusterList' });

const router = useRouter();
const uidKeyword = ref('');
const keyword = ref('');
/**
 * 后四项筛选（原版 43 首屏就有：导入方式 / 导入状态 / 集群状态 / 创建时间）。
 * 取值直接复用 helpers 里的枚举映射，避免文案与表格里的标签两套。
 */
const importTypeFilter = ref('');
const importStatusFilter = ref('');
const healthStatusFilter = ref('');
const createdAtRange = ref<[number, number] | null>(null);

/** 下拉选项（顺序与原版枚举一致）。 */
const IMPORT_TYPE_OPTIONS = Object.entries(IMPORT_TYPE_TEXT).map(
  ([value, label]) => ({ label, value }),
);
const IMPORT_STATUS_OPTIONS = Object.entries(IMPORT_STATUS_MAP).map(
  ([value, meta]) => ({ label: meta.text, value }),
);
const HEALTH_STATUS_OPTIONS = Object.entries(HEALTH_STATUS_MAP).map(
  ([value, meta]) => ({ label: meta.text, value }),
);
const loading = ref(false);


/**
 * 集群列表的列定义（原版 index-Bt92c6iG.js 的列集）。
 *
 * ⚠️ 「导入方式」在原版是**自适应可选列**：`isShow:false` + `useAdaptiveColumns` 的
 *    可选列机制 ⇒ 默认隐藏，只有当表格可用宽度容得下（其它列宽之和 + 100）时才出现。
 *    实测：1600 宽视口出现、1440 宽视口不出现。
 *    复刻此前把它当普通列恒显示 ⇒ 窄视口下比原版多一列。
 */
const CLUSTER_COLUMNS: Record<string, any>[] = [
  {
    slots: { content: 'clusterInfo' },
    title: '',
    type: 'expand',
    width: 48,
  },
  // 编号列走 slot 渲染成 el-link（对齐原版 renderMetadataUid）。
  {
    field: 'uid',
    slots: { default: 'uid' },
    title: '编号',
    width: 150,
  },
  { field: 'name', sortable: true, title: '集群名称', width: 150 },
  {
    field: 'description',
    minWidth: 240,
    slots: { default: 'description' },
    title: '描述',
  },
  // 集群版本：原版这一列没有宽度（弹性列），列宽预算里不计入。
  { field: 'k8sVersion', sortable: true, title: '集群版本' },
  {
    field: 'importType',
    slots: { default: 'importType' },
    title: '导入方式',
    width: 100,
  },
  {
    field: 'importStatus',
    slots: { default: 'importStatus' },
    sortable: true,
    title: '导入状态',
    width: 100,
  },
  {
    field: 'status',
    slots: { default: 'healthStatus' },
    sortable: true,
    title: '集群状态',
    width: 100,
  },
  {
    field: 'createdAt',
    slots: { default: 'createdAt' },
    sortable: true,
    title: '创建时间',
    width: 160,
  },
  {
    field: 'action',
    slots: { default: 'action' },
    title: '操作',
    width: 180,
  },
];

/** 可选列「导入方式」的最小宽度（原版 columnBudget 口径：100）。 */
const IMPORT_TYPE_MIN_WIDTH = 100;

/** 表格可用宽度（ResizeObserver 量表格容器）。 */
const tableWidth = ref(0);

/**
 * 其余列的宽度之和（原版 columnBudget 的 baseMinWidth 口径：width ?? minWidth ?? 0）。
 *
 * ⚠️ 原版把 minWidth 也计入（描述列是弹性列但 minWidth 计入预算）。
 */
const otherColumnsWidth = computed(() =>
  CLUSTER_COLUMNS.filter((c) => c.field !== 'importType').reduce(
    (sum, c) => sum + Number(c.width ?? c.minWidth ?? 0),
    0,
  ),
);

/** 「导入方式」是否显示（原版规则：可用宽度容得下才出现）。 */
const showImportType = computed(
  () =>
    tableWidth.value > 0 &&
    tableWidth.value >= otherColumnsWidth.value + IMPORT_TYPE_MIN_WIDTH,
);


/**
 * 当前列集 = 基准列 − 列设置隐藏的列，再叠加自适应可选列规则（「导入方式」）。
 */
function buildClusterColumns(): Record<string, any>[] {
  const hidden = hiddenColumns.value;
  const visible = CLUSTER_COLUMNS.filter(
    (c) => !c.field || !hidden.includes(c.field),
  );
  return showImportType.value
    ? visible
    : visible.filter((c) => c.field !== 'importType');
}
const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridEvents: {
    // 排序回源（服务端口径）：事件交给 onSortChange 做三态 + 重新取数。
    sortChange: (params: any) => onSortChange(params),
    // 行展开/收起 ⇒ 展开按钮的 aria-label 要在「展开当前行 / 收起当前行」间切换。
    toggleRowExpand: () => syncTableA11y(),
  },
  gridOptions: {
    columns: CLUSTER_COLUMNS,
    data: [],
    expandConfig: { padding: true },
    height: 'auto',
    // 分页器换成 el-pagination（原版是 el-pagination：共 N 条 / N条/页 / 前往页；
    // vxe 自带分页的文案是「共 N 条记录 1」，与原版对不上）⇒ 关掉自渲染。
    pagerConfig: { enabled: false },
    rowConfig: { isHover: true, keyField: 'uid' },
    // 原版点表头任意位置可排序；vxe 默认只响应右侧小箭头（ISSUE-138）。
    // 排序走**服务端**（与原版抓包一致：/cluster?…&sortBy=name&sortOrder=desc），
    // 所以 remote:true ⇒ vxe 只画箭头，行序由后端返回决定。
    sortConfig: { remote: true, trigger: 'cell' },
  },
});

/**
 * 表格容器（a11y 补丁的搜索根）。
 *
 * 补丁覆盖差异 C1（行展开 aria-label）与 C2（表头排序 aria-label）；
 * 展开态判定与文案翻转在 `#/utils/vxe-a11y` 里，这里只挑时机。
 */
const tableRoot = ref<HTMLElement | null>(null);

function syncTableA11y() {
  void nextTick(() => {
    const root = tableRoot.value;
    if (root) patchVxeA11y(root);
  });
}

/** 过滤后的全量行（客户端分页切片用）。 */
const filteredRows = ref<any[]>([]);

/** 分页（原版是 el-pagination：共 N 条 / 20条/页 / 前往页）。 */
const pageNum = ref(1);
const pageSize = ref(20);
const PAGE_SIZES = [10, 20, 50, 100];
/** 过滤后的总条数（分页器据此渲染页数）。 */
const total = ref(0);

const pagedRows = computed(() => {
  const start = (pageNum.value - 1) * pageSize.value;
  return filteredRows.value.slice(start, start + pageSize.value);
});

function onPageChange(next: number) {
  pageNum.value = Number(next) || 1;
  gridApi.setGridOptions({ data: pagedRows.value });
  syncTableA11y();
}

function onPageSizeChange(size: number) {
  pageSize.value = Number(size) || 20;
  pageNum.value = 1;
  gridApi.setGridOptions({ data: pagedRows.value });
  syncTableA11y();
}

/**
 * 服务端排序（ISSUE-138）。43 抓包口径：sortBy =
 * name / k8sVersion / importStatus / healthStatus / createTime（+ sortOrder）。
 *
 * ⚠️ 「集群状态」列的 field 是 `status`（展示用 status 插槽），后端参数名是 healthStatus。
 */
const sortBy = ref('');
const sortDir = ref<'' | 'asc' | 'desc'>('');
/** 当前排序列（换列时三态要重置为 asc，而不是接着上一列的 desc 走）。 */
const sortField = ref('');
const SORT_KEYS: Record<string, string> = {
  createdAt: 'createTime',
  k8sVersion: 'k8sVersion',
  name: 'name',
  status: 'healthStatus',
  importStatus: 'importStatus',
};

function onSortChange(params: any) {
  const field = params?.field ?? params?.property;
  if (!field || !SORT_KEYS[field]) return;
  // vxe 的 cell 触发每次只给 asc、不循环 ⇒ 三态自己维护（asc → desc → 取消）。
  const nextDir: Record<string, '' | 'asc' | 'desc'> = {
    asc: 'desc',
    desc: '',
  };
  const next =
    field === sortField.value ? (nextDir[sortDir.value] ?? 'asc') : 'asc';
  sortField.value = next ? field : '';
  sortBy.value = next ? SORT_KEYS[field] : '';
  sortDir.value = next;
  pageNum.value = 1;
  void load();
}

async function load() {
  loading.value = true;
  try {
    const res: any = await listClusters({
      pageNum: 1,
      pageSize: 1000,
      sortBy: sortBy.value || undefined,
      sortOrder: sortDir.value || undefined,
    });
    const rows = (res?.list ?? []).map((item: any) => toRow(item));
    // 六项筛选统一走纯计算层（编号/名称包含匹配、三个枚举精确匹配、创建时间区间）。
    const filtered = filterClusterRows(rows, {
      ...createdAtBounds(createdAtRange.value),
      healthStatus: healthStatusFilter.value,
      importStatus: importStatusFilter.value,
      importType: importTypeFilter.value,
      name: keyword.value,
      uid: uidKeyword.value,
    });
    filteredRows.value = filtered;
    total.value = filtered.length;
    const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize.value));
    if (pageNum.value > maxPage) pageNum.value = maxPage;
    gridApi.setGridOptions({ data: pagedRows.value });
  } catch {
    filteredRows.value = [];
    total.value = 0;
    gridApi.setGridOptions({ data: [] });
  } finally {
    loading.value = false;
    // 数据写完（含失败清空）⇒ 展开/排序控件补一次 aria-label。
    syncTableA11y();
  }
}

function reset() {
  uidKeyword.value = '';
  keyword.value = '';
  importTypeFilter.value = '';
  importStatusFilter.value = '';
  healthStatusFilter.value = '';
  createdAtRange.value = null;
  hiddenColumns.value = [];
  load();
}

function goDetail(row: any) {
  router.push(`/cluster/clusters/${row.uid}`);
}

function goEdit(row: any) {
  router.push(`/cluster/clusters/${row.uid}/edit`);
}

/** 模板插槽里的 row 是 any，这里收口一次类型。 */
function clusterInfoItems(row: Record<string, any>) {
  return infoItems(row as ClusterRow);
}


/**
 * 表格可用宽度 ⇒ 决定「导入方式」这个可选列是否出现（原版自适应规则）。
 */
let clusterResizeObserver: null | ResizeObserver = null;

function measureTableWidth() {
  const el = tableRoot.value;
  if (!el) {
    tableWidth.value = 0;
    return;
  }
  // 原版量的是 el-table 的 scrollbar wrap 宽度（= el-table 元素宽），复刻对应 vxe-table 元素宽。
  const table = el.querySelector('.vxe-table');
  tableWidth.value = table ? table.clientWidth : el.clientWidth;
}

onMounted(() => {
  load();
  measureTableWidth();
  measureSearchCardWidth();
  // 初始列集按实测宽度裁一次（否则首帧仍是含「导入方式」的完整列集）。
  gridApi.setGridOptions({ columns: buildClusterColumns() });
  if (typeof ResizeObserver !== 'undefined') {
    if (tableRoot.value) {
      clusterResizeObserver = new ResizeObserver(() => measureTableWidth());
      clusterResizeObserver.observe(tableRoot.value);
    }
    if (searchCardRef.value) {
      searchCardObserver = new ResizeObserver(() => measureSearchCardWidth());
      searchCardObserver.observe(searchCardRef.value);
    }
  }
});
onBeforeUnmount(() => {
  clusterResizeObserver?.disconnect();
  clusterResizeObserver = null;
  searchCardObserver?.disconnect();
  searchCardObserver = null;
});

/**
 * 筛选区响应式收起（原版 ProTable SearchForm 的 collapsed 语义）。
 *
 * 原版规则（20 环境活体实测 + ProTable 产物反编译）：
 *   · **默认收起**，只显示前 N 个筛选项 +「展开」；点「展开」显示全部并变「合并」；
 *   · N 由 searchCol 断点决定（默认 {xs:1,sm:2,md:2,lg:3,xl:4}，收起态显示 cols-1 项
 *     —— 操作区占第一行最后一个格子）；
 *   · 断点按**筛选卡宽度**判定：实测 1920 视口（卡宽 1669）→ xl → 收起 3 项；
 *     1280 视口（卡宽 1029）→ lg → 收起 2 项；
 *   · 工具条的搜索圆钮与表单里的「展开/合并」按钮控制同一个 collapsed 状态。
 *
 * ⚠️ 此前这里实现成「整张筛选卡显隐」（searchVisible），与原版语义不同。
 */
/**
 * 是否处于「收起」态。
 *
 * ⚠️ 默认 **展开**：43 原版实测（2026-12-10，1600 视口全新会话）
 * /cluster/clusters 首屏 6 个筛选项（编号 / 集群名称 / 导入方式 / 导入状态 /
 * 集群状态 / 创建时间）全部可见，工具条上的「展开/合并」并不隐藏它们。
 * 此前按 20 环境的 ProTable collapsed 语义默认收起（只显 3 项），与 43 不符；
 * 按产品要求恢复成 6 项常驻，收起机制保留在手动「合并」里。
 */
const filterCollapsed = ref(false);
const searchCardRef = ref<HTMLElement | null>(null);
const searchCardWidth = ref(0);
let searchCardObserver: null | ResizeObserver = null;

/**
 * 宽度 ⇒ 筛选区列数（原版 `searchCol` 的断点）。
 *
 * 拆成函数而不是嵌套三元：oxfmt 会抹掉嵌套三元的括号，而 eslint 的
 * `no-nested-ternary` 又要求括号 ⇒ 两个格式化器互斥，只能拆。
 */
function colsForWidth(width: number): number {
  if (width >= 1200) return 4;
  if (width >= 992) return 3;
  if (width >= 768 || width >= 576) return 2;
  return 1;
}

/** 收起时可见的筛选项数（searchCol[bp] - 1，至少 1）。 */
const collapsedCount = computed(() => {
  const w = searchCardWidth.value;
  if (w <= 0) return 3;
  return Math.max(colsForWidth(w) - 1, 1);
});

/** 第 index 个筛选项是否可见（收起时只显示前 collapsedCount 个）。 */
function showFilterItem(index: number): boolean {
  return !filterCollapsed.value || index < collapsedCount.value;
}

function measureSearchCardWidth() {
  const el = searchCardRef.value;
  searchCardWidth.value = el ? el.clientWidth : 0;
}

/** 列设置抽屉：可勾选的列（操作列恒在）。 */
const columnDrawerOpen = ref(false);
const COLUMN_OPTIONS = [
  { field: 'uid', label: '编号' },
  { field: 'name', label: '集群名称' },
  { field: 'description', label: '描述' },
  { field: 'k8sVersion', label: '集群版本' },
  { field: 'importType', label: '导入方式' },
  { field: 'importStatus', label: '导入状态' },
  { field: 'status', label: '集群状态' },
  { field: 'createdAt', label: '创建时间' },
];
const hiddenColumns = ref<string[]>([]);
const drawerChecked = ref<string[]>([]);

function openColumnDrawer() {
  drawerChecked.value = COLUMN_OPTIONS.filter(
    (c) => !hiddenColumns.value.includes(c.field),
  ).map((c) => c.field);
  columnDrawerOpen.value = true;
}

function applyColumnSetting() {
  hiddenColumns.value = COLUMN_OPTIONS.filter(
    (c) => !drawerChecked.value.includes(c.field),
  ).map((c) => c.field);
  columnDrawerOpen.value = false;
}

/** 列集变化 ⇒ 重设列并重打 a11y 补丁（表头是新建的节点）。 */
watch(
  [showImportType, hiddenColumns],
  () => {
    gridApi.setGridOptions({ columns: buildClusterColumns() });
    void nextTick(() => syncTableA11y());
  },
);
// 注册排序态来源 ⇒ 排序控件换成原版同构的 button.caret-wrapper，并按三态刷新高亮。
watchSortStates(() => sortStates(), tableRoot.value);

/** 当前排序态（列标题 + 方向），供排序控件高亮与 aria-sort 用。 */
function sortStates() {
  if (!sortField.value) return [];
  const title =
    [
      { field: 'createdAt', title: '创建时间' },
      { field: 'importStatus', title: '导入状态' },
      { field: 'k8sVersion', title: '集群版本' },
      { field: 'name', title: '集群名称' },
      { field: 'status', title: '集群状态' },
    ].find((c) => c.field === sortField.value)?.title ?? '';
  if (!title) return [];
  return [
    {
      order:
        sortDir.value === 'asc'
          ? ('ascending' as const)
          : (sortDir.value === 'desc'
            ? ('descending' as const)
            : ('none' as const)),
      title,
    },
  ];
}
</script>

<template>
  <div ref="tableRoot" v-loading="loading" class="page">
    <!--
      工具条：左侧「导入集群」（原版放在表格头部），右侧三个**圆形图标按钮**
      —— 刷新 / 列设置 / 搜索面板开关（原版 ProTable 的 toolButton）。
      原版这三个按钮没有文案也没有 tooltip ⇒ 这里同样不加 title。
    -->
    <div class="toolbar">
      <el-button
        type="primary"
        @click="router.push('/cluster/clusters/create')"
      >
        导入集群
      </el-button>
      <div class="toolbar-spacer"></div>
      <el-button circle size="small" @click="load">
        <AuthIcon name="refresh" />
      </el-button>
      <el-button circle size="small" @click="openColumnDrawer">
        <AuthIcon name="operation" />
      </el-button>
      <el-button
        circle
        data-testid="kb-table-search-toggle"
        size="small"
        @click="filterCollapsed = !filterCollapsed"
      >
        <AuthIcon name="search" />
      </el-button>
    </div>

    <!-- 筛选卡（搜索面板）：收起态只显示前 N 项（原版响应式 collapsed 语义） -->
    <div ref="searchCardRef" class="cluster-search">
      <!--
        筛选标签走 el-form-item（差异 C3）：原版是 ProTable search ⇒
        el-form + el-form-item，20 环境实测该页 formLabels = ['编号','集群名称']。
        旧实现只有 placeholder，指纹口径（只采 .el-form-item__label）判成「缺筛选标签」。
      -->
      <el-form class="cluster-filter" :inline="true" @submit.prevent>
        <el-form-item v-if="showFilterItem(0)" label="编号">
          <el-input
            v-model="uidKeyword"
            class="w-56"
            clearable
            placeholder="请输入编号"
            @keyup.enter="load"
          />
        </el-form-item>
        <el-form-item v-if="showFilterItem(1)" label="集群名称">
          <el-input
            v-model="keyword"
            class="w-56"
            clearable
            placeholder="请输入集群名称"
            @keyup.enter="load"
          />
        </el-form-item>
        <!-- 原版 43 首屏的另外四项（导入方式 / 导入状态 / 集群状态 / 创建时间） -->
        <el-form-item v-if="showFilterItem(2)" label="导入方式">
          <el-select
            v-model="importTypeFilter"
            class="w-44"
            clearable
            placeholder="全部"
          >
            <el-option
              v-for="item in IMPORT_TYPE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="showFilterItem(3)" label="导入状态">
          <el-select
            v-model="importStatusFilter"
            class="w-36"
            clearable
            placeholder="全部"
          >
            <el-option
              v-for="item in IMPORT_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="showFilterItem(4)" label="集群状态">
          <el-select
            v-model="healthStatusFilter"
            class="w-32"
            clearable
            placeholder="全部"
          >
            <el-option
              v-for="item in HEALTH_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="showFilterItem(5)" label="创建时间">
          <el-date-picker
            v-model="createdAtRange"
            class="w-72"
            end-placeholder="结束时间"
            range-separator="至"
            start-placeholder="开始时间"
            type="datetimerange"
          />
        </el-form-item>
      </el-form>
      <el-button type="primary" @click="load">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <!-- 原版表单里的「展开/合并」控制的是**筛选项收起**（不是行展开） -->
      <el-button @click="filterCollapsed = !filterCollapsed">
        {{ filterCollapsed ? '展开' : '合并' }}
      </el-button>
    </div>

    <!-- 列设置抽屉（勾选列；清空 / 确定） -->
    <el-drawer
      v-model="columnDrawerOpen"
      direction="rtl"
      size="320px"
      title="列设置"
    >
      <el-checkbox-group v-model="drawerChecked">
        <div
          v-for="item in COLUMN_OPTIONS"
          :key="item.field"
          class="column-option"
        >
          <el-checkbox :label="item.field">{{ item.label }}</el-checkbox>
        </div>
      </el-checkbox-group>
      <template #footer>
        <el-button @click="drawerChecked = []">清空</el-button>
        <el-button type="primary" @click="applyColumnSetting">确定</el-button>
      </template>
    </el-drawer>

    <Grid>
      <!--
        空态对齐原版 ProTable 的默认空槽（index-BQlyqNJs.js：`empty` 插槽默认渲染
        KbEmptyState compact + 暂无数据）：圆形图标底（64/48px，border-radius 全圆，
        primary-soft 底色）+ 24px glyph + 标题。原版图标是内联 sprite `#icon-empty-state`，
        路径逐字复刻自原版主 chunk。
      -->
      <template #empty>
        <div
          class="kb-empty kb-empty--neutral kb-empty--compact"
          role="status"
          data-testid="kb-empty-state"
        >
          <div class="kb-empty__art" aria-hidden="true">
            <svg aria-hidden="true" class="kb-empty__glyph" fill="none" viewBox="0 0 24 24">
              <path
                d="M3.75 13.5h4l1.2 2.1h6.1l1.2-2.1h4"
                stroke="currentColor"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="1.5"
              />
              <path
                d="M5.6 13.5 7 6.2a1.8 1.8 0 0 1 1.77-1.45h6.46A1.8 1.8 0 0 1 17 6.2l1.4 7.3v4.05a1.7 1.7 0 0 1-1.7 1.7H7.3a1.7 1.7 0 0 1-1.7-1.7V13.5Z"
                stroke="currentColor"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="1.5"
              />
              <path
                d="M10 8.6h4"
                opacity=".55"
                stroke="currentColor"
                stroke-linecap="round"
                stroke-width="1.5"
              />
            </svg>
          </div>
          <p class="kb-empty__title">暂无数据</p>
        </div>
      </template>
      <!--
        编号列：对齐原版 renderMetadataUid —— el-link（primary + text-mono），
        点编号跳集群详情页 /cluster/clusters/:uid（原版是 push(location.pathname + '/' + uid)）。
      -->
      <template #uid="{ row }">
        <el-link class="text-mono" type="primary" @click.stop="goDetail(row)">
          {{ row.uid }}
        </el-link>
      </template>

      <template #importType="{ row }">
        <el-tag v-if="row.importType" size="small" type="success">
          {{ importTypeText(row.importType) }}
        </el-tag>
        <span v-else>-</span>
      </template>

      <template #importStatus="{ row }">
        <el-tag
          v-if="importStatusOf(row.importStatus)"
          size="small"
          :type="importStatusOf(row.importStatus)?.tagType"
        >
          {{ importStatusOf(row.importStatus)?.text }}
        </el-tag>
        <span v-else>-</span>
      </template>

      <template #healthStatus="{ row }">
        <el-tag
          v-if="healthStatusOf(row.status)"
          size="small"
          :type="healthStatusOf(row.status)?.tagType"
        >
          {{ healthStatusOf(row.status)?.text }}
        </el-tag>
        <span v-else>-</span>
      </template>

      <template #description="{ row }">
        {{ row.description || '--' }}
      </template>

      <template #createdAt="{ row }">
        {{ ageText(row.createdAt) || '--' }}
      </template>

      <template #action="{ row }">
        <!-- 行内动作（差异 C6）：原版是 button.el-button.is-link + div.kb-op-actions，
             间距来自 EP 的 .el-button + .el-button{margin-left:12px}。 -->
        <div class="kb-op-actions">
          <KbRowAction icon="edit" label="编辑" @click.stop="goEdit(row)" />
          <KbRowAction icon="eye" label="查看" @click.stop="goDetail(row)" />
        </div>
      </template>

      <template #clusterInfo="{ row }">
        <div class="cluster-info">
          <div class="cluster-info__card">
            <div class="cluster-info__title">
              <i class="el-icon cluster-info__icon">
                <svg
                  aria-hidden="true"
                  fill="none"
                  height="1em"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                  width="1em"
                >
                  <rect height="14" rx="2" width="18" x="3" y="4" />
                  <path d="M8 21h8M12 17v4" />
                </svg>
              </i>
              <span>集群信息</span>
            </div>
            <div class="cluster-info__grid">
              <div
                v-for="item in clusterInfoItems(row)"
                :key="item.label"
                class="cluster-info__item"
                :style="{ gridColumn: `span ${item.span ?? 1}` }"
              >
                <div class="cluster-info__label">{{ item.label }}</div>
                <div
                  class="cluster-info__value"
                  :class="{
                    'cluster-info__value--mono': item.mono,
                    'cluster-info__value--secondary': item.secondary,
                  }"
                >
                  <el-tag
                    v-if="item.kind === 'tag'"
                    size="small"
                    :type="item.tagType"
                  >
                    {{ item.text }}
                  </el-tag>
                  <span v-else>{{ item.text }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </Grid>
    <!-- 分页器：原版在表格下方，el-pagination，文案「共 N 条 N条/页 … 前往 页」 -->
    <div class="table-pager">
      <el-pagination
        :current-page="pageNum"
        :page-size="pageSize"
        :page-sizes="PAGE_SIZES"
        :total="total"
        background
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="onPageChange"
        @size-change="onPageSizeChange"
      />
    </div>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.table-pager {
  display: flex;
  justify-content: flex-end;
  padding-top: 12px;
}

/* 筛选表单保持单行紧凑（EP inline 默认底距 18px，这里清零）。 */
.cluster-filter :deep(.el-form-item) {
  margin-bottom: 0;
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.toolbar-spacer {
  flex: 1;
}

.cluster-search {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.column-option {
  padding: 4px 0;
}

/*
 * 空态（逐字对齐原版 index-BE1sUuAM.css 的 .kb-empty 族）：
 *   art = 48px 圆（compact），primary-soft 底 + primary 前景；glyph 24px。
 *   原版变量换算：--kb-space-4=16px / -3=12px / -2=8px；
 *   --kb-color-primary-soft=var(--el-color-primary-light-9)、--kb-color-primary-text=var(--el-color-primary)。
 */
.kb-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 240px;
  padding: 24px 16px;
  text-align: center;
}

.kb-empty--compact {
  min-height: 120px;
  padding: 16px;
}

.kb-empty__art {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  margin-bottom: 12px;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
  border-radius: 9999px;
}

.kb-empty--compact .kb-empty__art {
  width: 48px;
  height: 48px;
  margin-bottom: 8px;
}

.kb-empty__glyph {
  width: 32px;
  height: 32px;
}

.kb-empty--compact .kb-empty__glyph {
  width: 24px;
  height: 24px;
}

.kb-empty__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
  color: #1f2329;
}

.w-56 {
  width: 224px;
}

/* 行内动作容器（差异 C6）：间距数字 = 原版实测 12px（EP .el-button + .el-button）。 */
.kb-op-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
}

.row-action {
  color: var(--el-color-primary);
  cursor: pointer;
}

/*
 * 编号列（el-link）的等宽字体。
 *
 * 原版 .text-mono 是**全局**规则（--kb-font-family-mono），复刻这边没有全局
 * .text-mono ⇒ 只给编号链接补上（计算栈与 .cluster-info__value--mono 同口径；
 * EP 未定义 --el-font-family-monospace）。
 */
.el-link.text-mono {
  font-family:
    ui-monospace, sfmono-regular, 'SF Mono', 'JetBrains Mono', menlo, consolas,
    'Liberation Mono', monospace;
}

/* 「集群信息」展开卡片：口径同原版 ClusterExpandedRow 的
   .cluster-expand-panel / .expand-card / .expand-card-body（4 列栅格 gap 10px 24px）。 */
.cluster-info {
  /* 原版 .cluster-expand-panel / .el-card.expand-card 的实底色都是 #f9fafb，
     边框 #eef0f3（原版主题取值）。用局部变量承载，暗色下回落到 EP 变量。 */
  --kb-ci-border: #eef0f3;
  --kb-ci-card-bg: #f9fafb;
  --kb-ci-panel-bg: #f9fafb;

  padding: 8px 16px;
  background: var(--kb-ci-panel-bg);
}

:global(html.dark) .cluster-info {
  --kb-ci-border: var(--el-border-color-light);
  --kb-ci-card-bg: var(--el-fill-color-light);
  --kb-ci-panel-bg: var(--el-fill-color);
}

.cluster-info__card {
  min-width: 300px;
  background: var(--kb-ci-card-bg);
  border: 1px solid var(--kb-ci-border);
  border-radius: 8px;
}

.cluster-info__title {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 10px 16px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--kb-ci-border);
}

.cluster-info__icon {
  font-size: 20px;
  color: var(--el-color-primary);
}

.cluster-info__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px 24px;
  padding: 12px 16px;
}

.cluster-info__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-start;
  min-width: 0;
}

.cluster-info__label {
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}

.cluster-info__value {
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.cluster-info__value--mono {
  /* 与原版 .text-mono 的计算栈一致（EP 未定义 --el-font-family-monospace）。 */
  font-family:
    ui-monospace, sfmono-regular, 'SF Mono', 'JetBrains Mono', menlo, consolas,
    'Liberation Mono', monospace;
}

.cluster-info__value--secondary {
  color: var(--el-text-color-secondary);
}
</style>
