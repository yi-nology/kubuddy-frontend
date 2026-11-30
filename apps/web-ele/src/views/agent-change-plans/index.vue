<script setup lang="ts">
/** Agent 变更审批（MCP change plans）。 */
import { onMounted, ref } from 'vue';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { requestClient } from '#/api/request';

defineOptions({ name: 'AgentChangePlans' });

const loading = ref(false);

function toRow(p: any) {
  return {
    __raw: p,
    createdAt: p?.metadata?.createTime ?? '',
    operation: p?.spec?.operation ?? '',
    planId: p?.metadata?.uid ?? p?.metadata?.name ?? '',
    state: p?.status?.state ?? p?.status?.status ?? '',
    subject: p?.spec?.subject ?? p?.spec?.target ?? '',
    type: p?.spec?.type ?? '',
  };
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'planId', title: 'Plan ID', width: 200 },
      { field: 'type', title: '类型', width: 140 },
      { field: 'operation', title: '操作', width: 160 },
      { field: 'subject', title: '对象', width: 220 },
      { field: 'state', title: '状态', width: 140 },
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
    const res: any = await requestClient.get<any>(
      '/api/mcp.kubuddy.cn/v4/change-plans',
    );
    gridApi.setGridOptions({
      data: (res?.list ?? []).map((item: any) => toRow(item)),
    });
  } catch {
    gridApi.setGridOptions({ data: [] });
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-button type="primary" @click="load">刷新</el-button>
    </div>
    <Grid />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  margin-bottom: 12px;
}
</style>
