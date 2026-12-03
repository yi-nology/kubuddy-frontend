<script setup lang="ts">
/** 系统配置列表。 */
import { onMounted, ref } from 'vue';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { requestClient } from '#/api/request';

import OidcLoginSettingsDialog from './components/OidcLoginSettingsDialog.vue';
import ResourceDisablePanel from './components/ResourceDisablePanel.vue';

defineOptions({ name: 'SystemConfigs' });

const loading = ref(false);
/** OIDC SSO 设置对话框（只对 ConfigLogin 行开放）。 */
const oidcVisible = ref(false);
/** 「禁用 K8s 资源」对话框（ConfigMenu 的界面）。 */
const disableVisible = ref(false);

function toRow(c: any) {
  return {
    __raw: c,
    name: c?.metadata?.name ?? '',
    targetType: c?.spec?.targetType ?? '',
    uid: c?.metadata?.uid ?? '',
    updatedAt: c?.metadata?.updateTime ?? '',
  };
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'name', title: '名称', width: 220 },
      { field: 'uid', title: 'UID', width: 160 },
      { field: 'targetType', title: '类型', width: 320 },
      { field: 'updatedAt', title: '更新时间', width: 220 },
      // 操作列：OIDC 的配置面（ConfigLogin 一行专属）。
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 140,
      },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

async function load() {
  loading.value = true;
  try {
    const res: any = await requestClient.get<any[]>(
      '/api/config.kubuddy.cn/v4/system-config',
    );
    gridApi.setGridOptions({
      data: (res ?? []).map((item: any) => toRow(item)),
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
      <el-button data-testid="btn-resource-disable" @click="disableVisible = true">
        禁用 K8s 资源
      </el-button>
    </div>
    <Grid>
      <template #action="{ row }">
        <a
          v-if="row.name === 'ConfigLogin'"
          class="row-action"
          data-testid="btn-oidc-settings"
          @click.stop="oidcVisible = true"
        >
          OIDC 设置
        </a>
      </template>
    </Grid>

    <OidcLoginSettingsDialog v-model="oidcVisible" @saved="load" />

    <el-dialog
      v-model="disableVisible"
      append-to-body
      title="禁用 K8s 资源"
      width="820px"
    >
      <ResourceDisablePanel v-if="disableVisible" />
    </el-dialog>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  margin-bottom: 12px;
}

.row-action {
  margin-right: 12px;
  color: var(--el-color-primary);
  cursor: pointer;
}
</style>
