<script setup lang="ts">
/**
 * Helm Release 列表（菜单路由 /helm/releases/list）。
 *
 * 取数：
 *   · 集群      GET /api/cluster.kubuddy.cn/v4/cluster
 *   · 命名空间  GET /k8s-api/{clusterId}/api/v1/namespaces
 *   · Release   GET /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases
 */
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusters } from '#/api/core/cluster';
import { listReleases } from '#/api/core/helm';
import { k8sNamespaces } from '#/api/core/k8s';

import { releasePagerConfig } from './pager';

defineOptions({ name: 'HelmReleaseList' });

const router = useRouter();

const clusters = ref<any[]>([]);
const namespaces = ref<string[]>([]);
const clusterId = ref('');
const namespace = ref('');
const keyword = ref('');
const loading = ref(false);

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    // 列与顺序对齐原版 /helm/releases/list（没有「集群」列，有「应用版本」）
    columns: [
      { field: 'name', title: '名称', width: 200 },
      { field: 'namespace', title: '命名空间', width: 150 },
      { field: 'revision', title: '修订号', width: 90 },
      { field: 'status', title: '状态', width: 110 },
      { field: 'chart', title: 'Chart', width: 200 },
      { field: 'chartVersion', title: 'Chart 版本', width: 130 },
      { field: 'appVersion', title: '应用版本', width: 130 },
      { field: 'updated', title: '更新时间', width: 220 },
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 160,
      },
    ],
    data: [],
    height: 'auto',
    // 0 行时不渲染页脚（对齐原版，见 ./pager.ts 的实测记录）；有行时保持原档位
    pagerConfig: releasePagerConfig(0),
  },
});

/**
 * 统一的「设行 + 同步页脚」入口。
 *
 * 原版 `/helm/releases/list` 在 0 条时**整个页脚不渲染**，而复刻此前始终画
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

async function loadClusters() {
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 1000 });
    const list = res?.list ?? [];
    clusters.value = Array.isArray(list) ? list : [];
  } catch {
    clusters.value = [];
    ElMessage.error('加载集群列表失败');
  }
  if (!clusterId.value) {
    const picked =
      clusters.value.find((c: any) => c?.status?.importStatus === 'success') ??
      clusters.value[0];
    clusterId.value = picked?.metadata?.uid ?? '';
  }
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
  if (!namespaces.value.includes(namespace.value)) {
    namespace.value = namespaces.value[0] ?? 'default';
  }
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
    const kw = keyword.value.trim();
    applyRows(kw ? rows.filter((row: any) => row.name.includes(kw)) : rows);
  } catch (error: any) {
    applyRows([]);
    ElMessage.error(error?.message ?? '加载 Release 列表失败');
  } finally {
    loading.value = false;
  }
}

function onReset() {
  keyword.value = '';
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

watch(clusterId, async () => {
  await loadNamespaces();
  await loadReleases();
});

watch(namespace, () => {
  loadReleases();
});

onMounted(async () => {
  await loadClusters();
  await loadNamespaces();
  await loadReleases();
});
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-select
        v-model="clusterId"
        class="w-64"
        placeholder="请选择集群"
        filterable
      >
        <el-option
          v-for="c in clusters"
          :key="c?.metadata?.uid"
          :label="c?.metadata?.name"
          :value="c?.metadata?.uid"
        />
      </el-select>
      <el-select
        v-model="namespace"
        class="w-48"
        placeholder="请选择命名空间"
        filterable
      >
        <el-option v-for="ns in namespaces" :key="ns" :label="ns" :value="ns" />
      </el-select>
      <el-input
        v-model="keyword"
        class="w-64"
        clearable
        placeholder="请输入 Release 名称"
        @keyup.enter="loadReleases"
      />
      <el-button type="primary" @click="loadReleases">查询</el-button>
      <el-button @click="onReset">重置</el-button>
      <el-button type="success" @click="router.push('/helm/releases/install')">
        安装
      </el-button>
      <!--
        原版工具条只有「安装」（表格头 tableHeader 段，产物 index-V_Z4P82Z.js）。
        「仓库管理」是**复刻自加**的（原版在 /helm/marketplace/repos 页才有），
        2026-12-12 r11 现网复采证实：原版 toolbar = [查询, 重置, 安装]，
        复刻 = [查询, 重置, 安装, 仓库管理] ⇒ 本轮删除以对齐。
      -->
    </div>

    <Grid>
      <template #action="{ row }">
        <a class="row-action" @click.stop="goDetail(row)">详情</a>
        <a class="row-action" @click.stop="goUpgrade(row)">升级</a>
      </template>
    </Grid>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.w-64 {
  width: 260px;
}

.w-48 {
  width: 200px;
}

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}
</style>
