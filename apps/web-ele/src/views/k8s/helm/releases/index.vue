<script setup lang="ts">
/**
 * Helm Release 列表（菜单路由 /helm/releases/list）。
 *
 * 取证基准（原版前端产物 `index-V_Z4P82Z.js` 逐字）：
 *   · 列集：
 *       [{prop:"searchCluster",label:e("search.cluster"),isShow:!1,search:{el:"input",span:1,render:F()}},
 *        {prop:"searchNamespace",label:e("search.namespace"),isShow:!1,search:{el:"input",span:1,render:H()}},
 *        {prop:"name",label:e("columns.name"),minWidth:160}, {prop:"namespace",...,width:140},
 *        {prop:"revision",...,width:90}, {prop:"status",...,width:120}, {prop:"chart",...,minWidth:200},
 *        {prop:"chartVersion",...,width:120}, {prop:"appVersion",...,width:120},
 *        {prop:"updated",...,width:180}, {prop:"operation",...,fixed:"right",width:150}]
 *     ⇒ 前两项是**隐藏列**，仅用于把「集群 / 命名空间」两个选择器
 *     渲染到 ProTable 的搜索区（带标签「集群」「命名空间」）；
 *   · 页面**没有关键字输入框**（旧复制侧的「请输入 Release 名称」是自加）；
 *   · 「安装」按钮在 **tableHeader 槽**（表头左侧），type=primary；
 *   · 表头右侧 ProTable 自带 3 个圆形图标钮（刷新 / 列设置 / 搜索开关）；
 *   · `pagination:!1` ⇒ 无分页器（见 ./pager.ts）；
 *   · 名称单元格 = `el-link`（type=primary, underline=never），在 `span[data-testid="release-row"]` 里；
 *   · 状态单元格 = `HelmReleaseStatusTag`（el-tag effect=dark size=small）；
 *   · 更新时间 = 原版 `gg()`：`YYYY-MM-DD HH:mm:ssZ`（早于 2000-01-01 显示 `--`）；
 *   · 行内操作 = 「详情」/「升级」两个 `el-button link`（primary）；
 *   · 集群/命名空间从 **URL query** 读（`?clusterId=..&namespace=..`），
 *     命名空间缺省 = `default`；集群不在可访问列表时取第一个。
 *
 * 取数：
 *   · 集群      GET /api/cluster.kubuddy.cn/v4/cluster
 *   · 命名空间  GET /k8s-api/{clusterId}/api/v1/namespaces
 *   · Release   GET /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases
 */
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { Search } from '@kubuddy/icons';

import { ElMessage } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusters } from '#/api/core/cluster';
import { listReleases } from '#/api/core/helm';
import { k8sNamespaces } from '#/api/core/k8s';
import AuthIcon from '#/components/AuthIcon.vue';
import { formatDateTime } from '#/utils/diagnostics-format';
import {
  collapsedItemCount,
  searchColsForViewport,
  viewportWidth,
} from '#/utils/searchCollapse';

import { releasePagerConfig } from './pager';

defineOptions({ name: 'HelmReleaseList' });

const router = useRouter();
const route = useRoute();

const clusters = ref<any[]>([]);
const namespaces = ref<string[]>([]);
const clusterId = ref('');
const namespace = ref('');
const loading = ref(false);
/**
 * 筛选区的展开/合并态（原版 ProTable 的通用按钮）。
 *
 * ⚠️ 实测原版 /helm/releases/list：集群/命名空间两个搜索项**始终可见**，
 * 「展开 / 合并」按钮点了也不增减字段（原版该列表只有两个搜索项，没有更多可展开的）
 * ⇒ 这里同样只切换按钮文案，不隐藏字段（与原版可见行为一致）。
 */
/**
 * 筛选区「收起 / 展开」与「筛选区整体显隐」是**两个独立状态**（原版实测）：
 *   · 筛选区整体显隐 = 表头右侧第 3 枚圆钮（搜索）控制，点它整个 .operation 隐藏；
 *   · 收起 / 展开 = 筛选区内的「展开 / 合并」按钮控制（收起态只露 cols−1 个筛选项）。
 */
const filterCollapsed = ref(true);
/** 筛选区整体可见（表头第 3 枚圆钮切换）。 */
const filterVisible = ref(true);

/**
 * 「展开 / 合并」按钮的出现条件（原版 ProTable 口径）：
 *   搜索列数 ≥ searchColsForViewport(视口宽)。
 * helm 列表有 2 个搜索列（集群 / 命名空间），由 20 环境与本机台架 5 个视口点实测钉死：
 *   1920 / 1440 / 1200 → 无「展开」；1024 / 768 → 有「展开」。
 */
const SEARCH_COL_COUNT = 2;
const viewport = ref(viewportWidth());
function onViewportResize() {
  viewport.value = viewportWidth();
}
const showExpandBtn = computed(
  () => SEARCH_COL_COUNT >= searchColsForViewport(viewport.value),
);
/** 收起态可见的筛选项数（cols − 1）。 */
const collapsedCount = computed(() => collapsedItemCount(viewport.value, 2));

/**
 * 列设置抽屉的 10 行（原版本机台架实测 2026-12-13，v4.3.7.2）：
 *   · 行序与表格列序一致，前两行是**搜索列**（集群 / 命名空间，默认不进表格）；
 *   · 「显示」开关真的控制表格列显隐（关掉「名称」⇒ 表格少一列；打开「集群」⇒ 表格多出该列）；
 *   · 「排序」开关 10 行全部可用、默认全关，打开后表头该列获得 is-sortable（本地排序，无请求）；
 *   · 抽屉 450px / rtl / 标题「列设置」/ 表头「列名 显示 排序」/ **无底部按钮**。
 * ⚠️ 「操作」列不在抽屉里（原版 10 行里没有它）⇒ 它始终显示、不受开关控制。
 */
const columnRows = reactive(
  [
    { key: 'searchCluster', label: '集群', show: false },
    { key: 'searchNamespace', label: '命名空间', show: false },
    { key: 'name', label: '名称', show: true },
    { key: 'namespace', label: '命名空间', show: true },
    { key: 'revision', label: '修订号', show: true },
    { key: 'status', label: '状态', show: true },
    { key: 'chart', label: 'Chart', show: true },
    { key: 'chartVersion', label: 'Chart 版本', show: true },
    { key: 'appVersion', label: '应用版本', show: true },
    { key: 'updated', label: '更新时间', show: true },
  ].map((r) => ({ ...r, sort: false })),
);

/** 列设置抽屉是否打开。 */
const columnDrawerOpen = ref(false);

/**
 * 列定义（列与顺序对齐原版 /helm/releases/list 的 B 数组，
 * 宽度取原版逐字：name 160 / namespace 140 / revision 90 / status 120 /
 * chart 200 / chartVersion 120 / appVersion 120 / updated 180 / operation 150）。
 * 前两行是原版的隐藏搜索列（isShow:!1），打开「显示」后才进表格。
 */
const COLUMN_DEFS: Record<string, Record<string, any>> = {
  searchCluster: { field: 'clusterName', minWidth: 140, title: '集群' },
  searchNamespace: {
    field: 'searchNamespace',
    minWidth: 140,
    title: '命名空间',
  },
  name: {
    field: 'name',
    minWidth: 160,
    slots: { default: 'name' },
    title: '名称',
  },
  namespace: { field: 'namespace', title: '命名空间', width: 140 },
  revision: { field: 'revision', title: '修订号', width: 90 },
  status: {
    field: 'status',
    slots: { default: 'status' },
    title: '状态',
    width: 120,
  },
  chart: { field: 'chart', title: 'Chart', width: 200 },
  chartVersion: { field: 'chartVersion', title: 'Chart 版本', width: 120 },
  appVersion: { field: 'appVersion', title: '应用版本', width: 120 },
  updated: {
    field: 'updated',
    slots: { default: 'updated' },
    title: '更新时间',
    width: 180,
  },
};

/** 依据抽屉开关生成表格列（show=false 的列不进表格；「操作」列固定追加在末尾）。 */
function buildColumns() {
  const cols: Record<string, any>[] = [];
  for (const row of columnRows) {
    if (!row.show) continue;
    const def = COLUMN_DEFS[row.key];
    if (!def) continue;
    cols.push({ ...def, sortable: row.sort });
  }
  cols.push({
    field: 'action',
    fixed: 'right',
    slots: { default: 'action' },
    title: '操作',
    width: 150,
  });
  return cols;
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: buildColumns(),
    data: [],
    height: 'auto',
    // 0 行时不渲染页脚（对齐原版，见 ./pager.ts 的实测记录）；有行时保持原档位
    pagerConfig: releasePagerConfig(0),
  },
});

/** 抽屉开关变化 ⇒ 重建列（原版「显示」开关真控列显隐、「排序」开关给列加 sortable）。 */
watch(
  () => columnRows.map((r) => `${r.key}:${r.show}:${r.sort}`).join(','),
  () => {
    gridApi.setGridOptions({ columns: buildColumns() });
  },
);

/**
 * 统一的「设行 + 同步页脚」入口。
 *
 * 原版 `/helm/releases/list` 在 0 条时**整个页脚不渲染**，而复制此前始终画
 * `.vxe-pager`「共 0 条记录 1」⇒ 所有写 data 的地方必须一起更新分页器，
 * 否则会重新出现空页脚。
 */
function applyRows(rows: any[]) {
  gridApi.setGridOptions({
    data: rows,
    pagerConfig: releasePagerConfig(rows.length),
  });
}

/** 集群 uid ⇒ 集群名（列表里的 clusterId 就是 metadata.uid）。 */
function clusterNameOf(uid: string): string {
  const hit = clusters.value.find((c: any) => c?.metadata?.uid === uid);
  return hit?.metadata?.name ?? uid;
}

/** 可访问集群 uid 列表（原版用 `w.clusterIds`）。 */
const clusterIds = computed(() =>
  clusters.value.map((c: any) => c?.metadata?.uid).filter(Boolean),
);

async function loadClusters() {
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 1000 });
    const list = res?.list ?? [];
    clusters.value = Array.isArray(list) ? list : [];
  } catch {
    clusters.value = [];
    ElMessage.error('加载集群列表失败');
  }
  // 原版：优先 URL 的 clusterId（且必须在可访问集群里），否则取第一个
  const fromQuery = String(route.query.clusterId ?? '');
  const picked =
    (fromQuery && clusterIds.value.includes(fromQuery) ? fromQuery : '') ||
    clusters.value.find((c: any) => c?.status?.importStatus === 'success')
      ?.metadata?.uid ||
    clusterIds.value[0] ||
    '';
  clusterId.value = picked;
}

async function loadNamespaces() {
  namespaces.value = [];
  if (!clusterId.value) return;
  try {
    const res: any = await k8sNamespaces(clusterId.value);
    const items = res?.items ?? [];
    namespaces.value = Array.isArray(items)
      ? items.map((it: any) => it?.metadata?.name ?? '').filter(Boolean)
      : [];
  } catch {
    namespaces.value = [];
  }
  // 原版：命名空间取 URL 的 namespace，缺省 = default（不在列表里也可用）
  const fromQuery = String(route.query.namespace ?? '');
  namespace.value = fromQuery || 'default';
}

async function loadReleases() {
  if (!clusterId.value || !namespace.value) {
    applyRows([]);
    return;
  }
  loading.value = true;
  try {
    const list = await listReleases(clusterId.value, namespace.value);
    const rows = (list ?? []).map((item: any) => ({
      appVersion: item.appVersion ?? '',
      chart: item.chart ?? '',
      chartName: item.chartName ?? '',
      chartVersion: item.chartVersion ?? '',
      clusterId: clusterId.value,
      clusterName: clusterNameOf(clusterId.value),
      name: item.name ?? '',
      namespace: item.namespace ?? namespace.value,
      revision: item.revision ?? 0,
      status: item.status ?? '',
      updated: item.updated ?? '',
    }));
    applyRows(rows);
  } catch (error: any) {
    applyRows([]);
    ElMessage.error(error?.message ?? '加载 Release 列表失败');
  } finally {
    loading.value = false;
  }
}

/** 重置：回到默认集群 / 命名空间（default）并重查。 */
function onReset() {
  clusterId.value = clusterIds.value[0] ?? '';
  namespace.value = 'default';
  loadReleases();
}

function goDetail(row: any) {
  router.push(
    `/helm/releases/${encodeURIComponent(row.clusterId)}/${encodeURIComponent(row.namespace)}/${encodeURIComponent(row.name)}/view`,
  );
}

function goUpgrade(row: any) {
  router.push(
    `/helm/releases/${encodeURIComponent(row.clusterId)}/${encodeURIComponent(row.namespace)}/${encodeURIComponent(row.name)}/upgrade`,
  );
}

/** 安装：原版带 clusterId / namespace 进入安装页。 */
function goInstall() {
  router.push({
    path: '/helm/releases/install',
    query: { clusterId: clusterId.value, namespace: namespace.value },
  });
}

/**
 * Release 状态色（原版 HelmReleaseStatusTag 逐字）：
 *   deployed → success；failed → danger；
 *   pending / pending-install / pending-upgrade / pending-rollback → warning；
 *   uninstalled / superseded → info；其余 → info。
 */
function statusType(status: string): 'danger' | 'info' | 'success' | 'warning' {
  switch (status) {
    case 'deployed': {
      return 'success';
    }
    case 'failed': {
      return 'danger';
    }
    case 'pending':
    case 'pending-install':
    case 'pending-rollback':
    case 'pending-upgrade': {
      return 'warning';
    }
    default: {
      return 'info';
    }
  }
}

watch(clusterId, async () => {
  await loadNamespaces();
  await loadReleases();
});

watch(namespace, () => {
  loadReleases();
});

onMounted(async () => {
  window.addEventListener('resize', onViewportResize);
  await loadClusters();
  await loadNamespaces();
  await loadReleases();
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', onViewportResize);
});
</script>

<template>
  <div v-loading="loading" class="page">
    <!--
      页面标题行（原版 .kb-page__title-row.width-full.flx-justify-between）：
      标题「Release 列表」+ 右侧按钮组（复刻此前整行缺失）。
      ⚠️ 原版标题左侧还有一枚 helm 图标（sprite #icon-helm），
      本仓无对应图标资源 ⇒ 本批只补标题文字（图标缺口记档）。
    -->
    <div class="kb-page__title-row width-full flx-justify-between">
      <div class="kb-page__title-left">
        <span class="kb-page__title">Release 列表</span>
      </div>
      <div class="kb-page__pre-buttons"></div>
      <div class="kb-page__buttons"></div>
    </div>

    <!--
      搜索区（原版 ProTable 的 table-search）：两个带标签的选择器 + 查询 / 重置。
      原版没有「请输入 Release 名称」输入框 ⇒ 此处不再自加关键字输入。
    -->
    <div v-show="filterVisible" class="search-card">
      <el-form
        :inline="true"
        class="search-form"
        @submit.prevent="loadReleases"
      >
        <!--
          收起态只露 collapsedCount 个筛选项（原版 ProTable：cols − 1）：
          1440 视口 cols=3 ⇒ 收起露 2 项（恰好两项全露）；
          1024 视口 cols=2 ⇒ 收起露 1 项（只露「集群」，点「展开」才见「命名空间」）。
        -->
        <el-form-item
          v-if="!filterCollapsed || 0 < collapsedCount"
          label="集群"
        >
          <el-select
            v-model="clusterId"
            class="search-field"
            filterable
            placeholder="请选择集群"
          >
            <el-option
              v-for="c in clusters"
              :key="c?.metadata?.uid"
              :label="c?.metadata?.name"
              :value="c?.metadata?.uid"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          v-if="!filterCollapsed || 1 < collapsedCount"
          label="命名空间"
        >
          <el-select
            v-model="namespace"
            class="search-field"
            filterable
            placeholder="请选择命名空间"
          >
            <el-option
              v-for="ns in namespaces"
              :key="ns"
              :label="ns"
              :value="ns"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="loadReleases">
            <el-icon class="mr-1"><Search /></el-icon>
            查询
          </el-button>
          <!-- 原版「重置」按钮带 Delete（垃圾桶）图标，逐字 path 见 AuthIcon。 -->
          <el-button @click="onReset">
            <AuthIcon name="delete" />
            重置
          </el-button>
          <!--
            原版文案：收起态「展开」/ 展开态「合并」。
            按钮**只在窄屏出现**（搜索列数 ≥ cols[断点]）——1920/1440/1200 实测无、1024/768 实测有。
          -->
          <el-button
            v-if="showExpandBtn"
            @click="filterCollapsed = !filterCollapsed"
          >
            {{ filterCollapsed ? '展开' : '合并' }}
          </el-button>
        </el-form-item>
      </el-form>
    </div>

    <!--
      表格卡片（原版 .card.table-main）：卡片里先一条表头（.table-header > .header-button-lf），
      「安装」按钮在这条表头里 —— 原版实测容器链
      .header-button-lf > .table-header > .card.table-main（卡片内的头部条）。
      复刻此前把它放在卡片**外面**的 .grid-header ⇒ 入口位置与原版不一致，本批移进卡片内。
    -->
    <div class="table-card">
      <div class="table-header">
        <div class="header-button-lf">
          <el-button type="primary" @click="goInstall">安装</el-button>
        </div>
        <!--
          表头右侧**三枚**圆形图标钮（原版 .header-button-rf 实测 2026-12-13：
          刷新 / 列设置 / 搜索，逐字图标 path 见 AuthIcon，原版三钮无文案无 tooltip）：
            · 刷新   → 重新拉 releases（原版实测发出 GET .../releases）；
            · 列设置 → 打开「列设置」抽屉；
            · 搜索   → 切换**筛选区整体显隐**（原版实测点它后 .operation 不可见）。
        -->
        <div class="header-button-ri">
          <el-button circle @click="loadReleases">
            <AuthIcon name="refresh" />
          </el-button>
          <el-button circle @click="columnDrawerOpen = true">
            <AuthIcon name="operation" />
          </el-button>
          <el-button
            circle
            data-testid="kb-table-search-toggle"
            @click="filterVisible = !filterVisible"
          >
            <AuthIcon name="search" />
          </el-button>
        </div>
      </div>

      <Grid>
        <template #name="{ row }">
          <span data-testid="release-row">
            <el-link type="primary" underline="never" @click="goDetail(row)">
              {{ row.name }}
            </el-link>
          </span>
        </template>
        <template #status="{ row }">
          <el-tag
            :type="statusType(row.status)"
            data-testid="status-badge"
            effect="dark"
            size="small"
          >
            {{ row.status || 'unknown' }}
          </el-tag>
        </template>
        <template #updated="{ row }">
          {{ formatDateTime(row.updated) }}
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="goDetail(row)">详情</el-button>
          <el-button link type="primary" @click="goUpgrade(row)">
            升级
          </el-button>
        </template>
      </Grid>
    </div>

    <!--
      列设置抽屉（原版实测 2026-12-13：450px / rtl / 标题「列设置」/
      表头「列名 显示 排序」/ 10 行 / **无底部按钮**，只有右上角关闭钮）。
      「显示」开关真控表格列显隐、「排序」开关给该列加 sortable（默认全关）。
    -->
    <el-drawer
      v-model="columnDrawerOpen"
      direction="rtl"
      size="450px"
      title="列设置"
    >
      <el-table :data="columnRows" class="column-picker" size="small">
        <el-table-column label="列名" prop="label" />
        <el-table-column label="显示" width="80">
          <template #default="{ row }">
            <el-switch v-model="row.show" />
          </template>
        </el-table-column>
        <el-table-column label="排序" width="80">
          <template #default="{ row }">
            <el-switch v-model="row.sort" />
          </template>
        </el-table-column>
      </el-table>
    </el-drawer>
  </div>
</template>

<style scoped>
/* 页面标题行（原版 .kb-page__title-row）：左侧标题 + 右侧按钮组。 */
.kb-page__title-row {
  display: flex;
  align-items: center;
  padding: 12px 0;
}

.flx-justify-between {
  justify-content: space-between;
}

.kb-page__title-left {
  display: flex;
  gap: 6px;
  align-items: center;
}

.kb-page__title {
  font-size: 20px;
  font-weight: 600;
  color: var(--el-color-primary);
}

.kb-page__pre-buttons,
.kb-page__buttons {
  display: flex;
  align-items: center;
}

.page {
  padding: 12px;
}

/* 搜索卡（原版的 table-search 区）。 */
.search-card {
  padding: 16px 16px 0;
  margin-bottom: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
}

/*
 * 表单改 flex 容器：element-plus 的 .el-form--inline 本身是普通块布局
 * （.el-form-item 才是 inline-flex），只有把 form 变成 flex 才能让
 * 操作区 form-item 的 margin-left:auto 把「查询 / 重置」推到行尾靠右。
 */
.search-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}

/*
 * 原版筛选区是 grid 两列 1fr：每列约 380px、select 约 300px
 * （2026-12-13 实测）。复刻用 flex 1 1 auto + max-width 收敛到同一宽度。
 */
.search-form :deep(.el-form-item) {
  flex: 1 1 auto;
  max-width: 420px;
  margin-bottom: 16px;
}

/* 操作区（查询 / 重置 / 展开）不参与伸缩，靠右。 */
.search-form :deep(.el-form-item:last-child) {
  flex: 0 0 auto;
  width: auto;
  max-width: none;
  margin-left: auto;
}

.search-field {
  width: 100%;
  min-width: 260px;
}

/* 表格卡片（原版 .card.table-main）：卡片内先表头，再表格。 */
.table-card {
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
}

/* 卡片内的表头条（原版 .table-header）。 */
.table-header {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
}

/* 表头左侧操作区（原版 .header-button-lf）。 */
.header-button-lf {
  display: flex;
  gap: 8px;
  align-items: center;
}

/* 表头右侧操作区（原版 .header-button-rf）：三枚圆形图标钮。 */
.header-button-ri {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-left: auto;
}

/* 列设置抽屉里的三列（列名 / 显示 / 排序），与审计页同款。 */
.column-picker :deep(.el-table__header th) {
  font-weight: 500;
  color: var(--el-text-color-regular);
  text-align: center;
  background: var(--el-fill-color-light);
}

.column-picker :deep(.el-table__body td) {
  text-align: center;
}
</style>
