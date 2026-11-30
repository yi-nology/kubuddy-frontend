<script setup lang="ts">
/**
 * 回滚 Helm Release（菜单路由 /helm/releases/:clusterId/:namespace/:name/rollback）。
 *
 * 取数：
 *   · 历史版本  GET /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}/revisions
 *   · 回滚      POST /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}/rollback
 */
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listRevisions, rollbackRelease } from '#/api/core/helm';

defineOptions({ name: 'HelmReleaseRollback' });

const route = useRoute();
const router = useRouter();

const clusterId = String(route.params.clusterId ?? '');
const namespace = String(route.params.namespace ?? '');
const releaseName = String(route.params.name ?? '');

const form = ref({
  revision: undefined as number | undefined,
  timeout: 300,
  wait: false,
});

const loading = ref(false);
const submitting = ref(false);

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'revision', title: '修订号', width: 100 },
      { field: 'updated', title: '更新时间', width: 220 },
      { field: 'status', title: '状态', width: 110 },
      { field: 'chart', title: 'Chart', width: 220 },
      { field: 'description', title: '描述', minWidth: 240 },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

const revisionOptions = ref<any[]>([]);

async function loadRevisions() {
  loading.value = true;
  try {
    const list = await listRevisions(clusterId, namespace, releaseName);
    const rows = (list ?? []).map((item: any) => ({
      chart: item.chart ?? '',
      description: item.description ?? '',
      revision: item.revision ?? 0,
      status: item.status ?? '',
      updated: item.updated ?? '',
    }));
    gridApi.setGridOptions({ data: rows });
    revisionOptions.value = rows;
    // 默认目标：当前版本的前一个（可回滚的历史版本）
    if (rows.length >= 2) {
      form.value.revision = rows[1]?.revision;
    } else if (rows.length === 1) {
      form.value.revision = rows[0]?.revision;
    }
  } catch (error: any) {
    gridApi.setGridOptions({ data: [] });
    revisionOptions.value = [];
    ElMessage.error(error?.message ?? '加载历史版本失败');
  } finally {
    loading.value = false;
  }
}

async function submit() {
  if (!form.value.revision) {
    ElMessage.warning('请选择目标 Revision');
    return;
  }
  submitting.value = true;
  try {
    const res: any = await rollbackRelease(clusterId, namespace, releaseName, {
      revision: form.value.revision,
      timeout: form.value.timeout,
      wait: form.value.wait,
    });
    ElMessage.success(
      `回滚已提交${res?.sessionId ? `（会话 ${res.sessionId}）` : ''}`,
    );
    router.push(
      `/helm/releases/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}/view`,
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '回滚失败');
  } finally {
    submitting.value = false;
  }
}

onMounted(loadRevisions);
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="breadcrumb">
      <span>{{ clusterId }}</span>
      <span class="sep">/</span>
      <span>{{ namespace }}</span>
      <span class="sep">/</span>
      <span>{{ releaseName }}</span>
    </div>

    <el-card shadow="never">
      <p class="confirm">
        确认要将 {{ releaseName }}（{{ namespace }}）回滚到指定版本？
      </p>
      <el-form :model="form" label-width="130px">
        <el-form-item label="目标 Revision">
          <el-select
            v-model="form.revision"
            class="w-64"
            placeholder="请选择目标版本"
          >
            <el-option
              v-for="r in revisionOptions"
              :key="r.revision"
              :label="`修订 ${r.revision} · ${r.chart || '-'}`"
              :value="r.revision"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="等待就绪">
          <el-switch v-model="form.wait" />
        </el-form-item>
        <el-form-item label="超时 (秒)">
          <el-input-number v-model="form.timeout" :min="0" :step="30" />
        </el-form-item>
        <el-form-item>
          <el-button :loading="submitting" type="primary" @click="submit">
            确认回滚
          </el-button>
          <el-button @click="router.back()">取消</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <h4 class="section-title">历史版本</h4>
    <Grid />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.breadcrumb {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.sep {
  margin: 0 4px;
}

.confirm {
  margin: 4px 0 14px;
  font-weight: 500;
}

.section-title {
  margin: 18px 0 8px;
}

.w-64 {
  width: 320px;
}
</style>
