<script setup lang="ts">
/**
 * 通用 K8s 资源页（承接菜单里所有 /k8s/** 列表路由）。
 *
 * vben 化要点：
 *  - 表格用 **VbenVxeGrid**（vxe-table）⇒ 列/分页 schema 化；
 *  - 列定义来自「资源描述表」columns.ts ⇒ 一套页面覆盖 100+ 资源类型；
 *    每种资源的列名对齐原版表头（语义对拍门按标签比对）。
 *  - 左侧集群选择器 + 右侧筛选区沿用 KuBuddy 的交互语义。
 *
 * ⚠️ 路由有两族形态（见 helpers.ts）：族 A = /k8s/api/{resource}（无路径参数），
 *    族 B = /k8s/:clusterId/{group}/:version[/namespaces/:ns]/{resource}。
 *    ⇒ 资源定位一律走 resolveResourceContext(route)（按 route pattern 判族）。
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusterCache, unwrapList } from '#/api/core/cluster';
import { k8sList } from '#/api/core/k8s';
import { useClusterStore } from '#/store/cluster';
import { useMenuStore } from '#/store/menu';

import { apiRefUrl, columnsOf, officialDocUrl, toRow } from './columns';
import ExportCsvDialog from './components/ExportCsvDialog.vue';
import LabelKeyFilter from './components/LabelKeyFilter.vue';
import NodeShellDialog from './components/NodeShellDialog.vue';
import NodeSummaryBar from './components/NodeSummaryBar.vue';
import { isExportable } from './exportColumns';
import {
  objectDetailPath,
  resolveResourceContext,
  routePatternOf,
} from './helpers';

defineOptions({ name: 'K8sResourceList' });

const route = useRoute();
const router = useRouter();
const clusterStore = useClusterStore();
const menuStore = useMenuStore();

const clusterKeyword = ref('');
const keyword = ref('');
const namespace = ref('');
const allRows = ref<Record<string, any>[]>([]);
const loading = ref(false);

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

/** 该资源是否命名空间级（决定 cluster-cache 的 namespaced 参数）。 */
const namespaced = computed(
  () =>
    currentMenuNode.value?.auth?.scopeType === 'namespace' ||
    ctx.value.namespace !== '',
);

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
  apiRefUrl(
    ctx.value.apiGroup
      ? `${ctx.value.apiGroup}/${ctx.value.version}`
      : ctx.value.version,
    ctx.value.resource,
  ),
);

/** 列定义 = 逐资源列 + 操作列。 */
function buildColumns() {
  const cols = columnsOf(ctx.value.resource).map((c) => ({ ...c }));
  cols.push({
    field: 'action',
    slots: { default: 'action' },
    title: '操作',
    width: 200,
  });
  return cols;
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: buildColumns(),
    data: [],
    height: 'auto',
    keepSource: true,
    pagerConfig: {
      pageSize: 20,
      pageSizes: [10, 20, 50, 100],
    },
  },
});

const clusters = computed(() => clusterStore.clusters);

const filteredClusters = computed(() => {
  const kw = clusterKeyword.value.trim();
  if (!kw) return clusters.value;
  return clusters.value.filter((c: any) =>
    String(c?.metadata?.name ?? '').includes(kw),
  );
});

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
  const ns = namespace.value.trim();
  let rows = allRows.value;
  if (ns) {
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
  gridApi.setGridOptions({ data: rows });
}

/** 标签筛选变化 ⇒ 重刷表格。 */
function onLabelChange(selector: string) {
  labelSelector.value = selector;
  applyFilter();
}

/** 拉取资源列表：先走集群缓存，缓存没有再直连 apiserver。 */
async function loadItems() {
  const id =
    ctx.value.clusterId ||
    clusterStore.currentId ||
    (await clusterStore.ensureClusterId());
  if (!id || !ctx.value.resource) {
    allRows.value = [];
    applyFilter();
    return;
  }
  loading.value = true;
  try {
    let rows: Record<string, any>[] = [];
    try {
      const res: any = await listClusterCache({
        aliveType: 'alive',
        apiGroup: ctx.value.apiGroup,
        clusterId: id,
        namespaced: namespaced.value ? 'true' : 'false',
        namespace: namespace.value || undefined,
        pageNum: 1,
        pageSize: 1000,
        resource: ctx.value.resource,
      });
      rows = unwrapList(res).map((it: any) =>
        toRow(it?.data ?? it, it?.clusterName || clusterNameOf(id)),
      );
    } catch {
      rows = [];
    }
    if (rows.length === 0) {
      try {
        const res: any = await k8sList(
          id,
          ctx.value.apiGroup,
          ctx.value.resource,
          namespace.value || undefined,
        );
        rows = (res?.items ?? []).map((it: any) =>
          toRow(it, clusterNameOf(id)),
        );
      } catch {
        rows = [];
      }
    }
    allRows.value = rows;
  } finally {
    loading.value = false;
    applyFilter();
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

function onReset() {
  clusterKeyword.value = '';
  keyword.value = '';
  namespace.value = '';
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

onMounted(async () => {
  await clusterStore.load();
  if (!clusterStore.currentId) {
    await clusterStore.ensureClusterId();
  }
  loadItems();
});
</script>

<template>
  <div class="k8s-resource">
    <aside class="cluster-pane">
      <div class="pane-title">集群</div>
      <el-input
        v-model="clusterKeyword"
        clearable
        placeholder="输入关键字进行过滤"
      />
      <div class="cluster-list">
        <div v-if="filteredClusters.length === 0" class="empty">暂无数据</div>
        <div
          v-for="c in filteredClusters"
          :key="c?.metadata?.uid"
          class="cluster-item"
          :class="{ active: clusterStore.currentId === c?.metadata?.uid }"
          @click="clusterStore.select(c?.metadata?.uid ?? '')"
        >
          {{ c?.metadata?.name }}
        </div>
      </div>
      <div class="cluster-actions">
        <el-button size="small" @click="loadItems">查询</el-button>
        <el-button size="small" @click="onReset">重置</el-button>
      </div>
    </aside>

    <section class="resource-pane">
      <div class="pane-head">
        <span class="name-label">名称:</span>
        <el-input
          v-model="keyword"
          class="name-input"
          clearable
          placeholder="请输入名称"
          @keyup.enter="applyFilter"
        />
        <el-input
          v-if="namespaced"
          v-model="namespace"
          class="ns-input"
          clearable
          placeholder="请输入名称空间"
          @keyup.enter="applyFilter"
        />
        <el-button size="small" type="primary" @click="applyFilter">
          查询
        </el-button>
        <el-button size="small" @click="onReset">重置</el-button>
        <el-button size="small" type="success" @click="goCreate">
          新增{{ resourceTitle }}
        </el-button>
        <el-button v-if="exportable" size="small" @click="exportVisible = true">
          导出 CSV
        </el-button>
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
        <span class="loaded">已加载 {{ allRows.length }} 条</span>
      </div>
      <NodeSummaryBar
        v-if="isNodeResource"
        :cluster-id="ctx.clusterId || clusterStore.currentId"
      />
      <Grid v-loading="loading">
        <template #action="{ row }">
          <a
            v-if="hasDetailsPage"
            class="row-action"
            @click.stop="goDetail(row)"
            >查看</a
          >
          <a class="row-action" @click.stop="goEdit(row)">编辑</a>
          <a
            v-if="isNodeResource"
            class="row-action"
            @click.stop="openNodeShell(row)"
            >Shell</a
          >
        </template>
      </Grid>
    </section>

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
  gap: 12px;
  height: 100%;
  padding: 12px;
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
  gap: 10px;
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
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
