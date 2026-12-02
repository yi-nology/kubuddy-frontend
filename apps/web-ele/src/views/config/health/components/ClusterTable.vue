<script setup lang="ts">
/**
 * 「集群同步状态」表（对齐上游 `ClusterTable-CWDnVWbw.js`）。
 *
 * 行内两个动作都发 `POST /diagnostics/actions`：
 *   `{action:'cluster-sync-restart', clusterId: row.uid}` / `{action:'cluster-ping', clusterId: row.uid}`。
 * 成功 toast 用后端回填的 `message`（「集群 X 连通正常」/「已重建集群 X 的 N 个异常资源任务…」/
 * 「集群 X 当前没有需要重试的资源」）。
 */
import type { DiagnosticsActionResult } from '#/api/core/diagnostics';

import { computed, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { runDiagnosticsAction } from '#/api/core/diagnostics';

defineOptions({ name: 'HealthClusterTable' });

const props = defineProps<{
  clusters: any[];
}>();

const emit = defineEmits<{ changed: [] }>();

const running = ref('');
const rows = computed(() => props.clusters ?? []);

async function runAction(action: string, clusterId: string) {
  running.value = `${clusterId}:${action}`;
  try {
    const result: DiagnosticsActionResult = await runDiagnosticsAction({
      action,
      clusterId,
    });
    if (result?.success === false) {
      ElMessage.warning(result?.message || '动作未生效');
    } else {
      ElMessage.success(result?.message || '已生效');
    }
    emit('changed');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '执行失败');
  } finally {
    running.value = '';
  }
}
</script>

<template>
  <el-card shadow="never">
    <template #header>集群同步状态</template>
    <el-table :data="rows" empty-text="暂无集群" size="small" row-key="uid">
      <el-table-column label="集群名称" min-width="180">
        <template #default="{ row }">
          <span class="mono">{{ row.name || row.uid }}</span>
        </template>
      </el-table-column>
      <el-table-column label="K8s 版本" prop="k8sVersion" width="140" />
      <el-table-column label="缓存健康" width="120">
        <template #default="{ row }">
          <el-tag
            :type="row.healthStatus === 'healthy' ? 'success' : 'warning'"
          >
            {{ row.healthStatus || '-' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="导入状态" prop="importStatus" width="120" />
      <el-table-column label="缓存对象" prop="cachedObjectCount" width="110" />
      <el-table-column label="最近全量同步" width="200">
        <template #default="{ row }">
          {{ row.lastFullSyncEndTime || '-' }}
        </template>
      </el-table-column>
      <el-table-column label="apiserver" min-width="200">
        <template #default="{ row }">
          <span class="mono">{{ row.apiServerHost || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="230">
        <template #default="{ row }">
          <el-button
            :loading="running === `${row.uid}:cluster-sync-restart`"
            size="small"
            @click="runAction('cluster-sync-restart', row.uid)"
          >
            重启全量同步
          </el-button>
          <el-button
            :loading="running === `${row.uid}:cluster-ping`"
            size="small"
            @click="runAction('cluster-ping', row.uid)"
          >
            检测连通性
          </el-button>
        </template>
      </el-table-column>
    </el-table>
  </el-card>
</template>

<style scoped>
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
</style>
