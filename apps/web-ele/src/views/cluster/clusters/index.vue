<script setup lang="ts">
/** Kubernetes 集群列表。 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusters } from '#/api/core/cluster';

defineOptions({ name: 'ClusterList' });

const router = useRouter();
const keyword = ref('');
const loading = ref(false);

function toRow(c: any) {
  return {
    __raw: c,
    apiServerUrl: c?.spec?.apiServerUrl ?? '',
    createdAt: c?.metadata?.createTime ?? '',
    description: c?.spec?.description ?? '',
    importStatus: c?.status?.importStatus ?? '',
    name: c?.metadata?.name ?? '',
    status: c?.status?.status ?? '',
    timeZone: c?.spec?.timeZone ?? '',
    uid: c?.metadata?.uid ?? '',
  };
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'name', title: '名称', width: 200 },
      { field: 'apiServerUrl', title: 'API Server 地址', width: 280 },
      { field: 'importStatus', title: '导入状态', width: 120 },
      { field: 'status', title: '健康状态', width: 120 },
      { field: 'timeZone', title: '时区', width: 140 },
      { field: 'description', title: '描述', width: 240 },
      { field: 'createdAt', title: '创建时间', width: 200 },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

async function load() {
  loading.value = true;
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 1000 });
    const rows = (res?.list ?? []).map((item: any) => toRow(item));
    const kw = keyword.value.trim();
    gridApi.setGridOptions({
      data: kw ? rows.filter((r: any) => r.name.includes(kw)) : rows,
    });
  } catch {
    gridApi.setGridOptions({ data: [] });
  } finally {
    loading.value = false;
  }
}

function goDetail(row: any) {
  router.push(`/cluster/clusters/${row.uid}`);
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-input
        v-model="keyword"
        class="w-64"
        clearable
        placeholder="请输入集群名称"
        @keyup.enter="load"
      />
      <el-button type="primary" @click="load">查询</el-button>
      <el-button
        @click="
          keyword = '';
          load();
        "
      >
        重置
      </el-button>
      <el-button
        type="success"
        @click="router.push('/cluster/clusters/create')"
      >
        导入集群
      </el-button>
    </div>
    <Grid>
      <template #action="{ row }">
        <a class="row-action" @click.stop="goDetail(row)">查看</a>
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
  gap: 8px;
  margin-bottom: 12px;
}

.w-64 {
  width: 260px;
}

.row-action {
  color: var(--el-color-primary);
  cursor: pointer;
}
</style>
