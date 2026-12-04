<script setup lang="ts">
/**
 * 「集群」表（逐字移植原版 v4.3.7.1 `ClusterTable-DbPX_DHg.js`）。
 *
 * 列序与原版一致：集群名称（名称 + uid）/ K8s 版本 / 缓存健康（状态标签 + reason）/
 * 导入状态 / 同步异常（失败任务数）/ 缓存对象 / 最近全量同步（相对时间）/ apiserver /
 * 操作（重启全量同步、检测连通性）。
 *
 * 口径要点（原版行为，勿改）：
 *   · healthStatus / importStatus 走中文映射（ready→正常、success→导入成功）；
 *   · 同步异常 = syncTasks 里全量或增量任一为 failed 的条数，为 0 时显示裸 `0`；
 *   · 最近全量同步用**相对时间**（原版 KbTime 组件）；
 *   · 动作只 emit，确认框与请求由页面执行（与原版页面同构）。
 */
import { computed } from 'vue';

import {
  formatRelativeTime,
  HEALTH_STATUS_TAG,
  HEALTH_STATUS_TEXT,
  IMPORT_STATUS_TEXT,
} from '#/utils/diagnostics-format';

defineOptions({ name: 'HealthClusterTable' });

const props = defineProps<{
  clusters: any[];
  loading?: boolean;
  runningAction?: string;
  runningClusterId?: string;
}>();

const emit = defineEmits<{ action: [kind: string, clusterId: string] }>();

const rows = computed(() => props.clusters ?? []);

/** 同步异常数（原版 `f`）：全量或增量任一 failed 即计一条。 */
function syncIssueCount(cluster: any): number {
  return (cluster?.syncTasks ?? []).filter(
    (task: any) =>
      task?.fullSyncStatus === 'failed' ||
      task?.incrementalSyncStatus === 'failed',
  ).length;
}

function healthText(status?: string): string {
  return HEALTH_STATUS_TEXT[status ?? ''] ?? (status || '-');
}

function healthTagType(status?: string): string {
  return HEALTH_STATUS_TAG[status ?? ''] ?? 'info';
}

function importText(status?: string): string {
  return IMPORT_STATUS_TEXT[status ?? ''] ?? (status || '-');
}

function lastFullSync(cluster: any): string {
  return cluster?.lastFullSyncEndTime
    ? formatRelativeTime(cluster.lastFullSyncEndTime)
    : '-';
}

function isRunning(cluster: any, kind: string): boolean {
  return (
    props.runningClusterId === cluster?.uid && props.runningAction === kind
  );
}
</script>

<template>
  <el-table v-loading="loading" :data="rows" border height="100%" size="small">
    <el-table-column fixed="left" label="集群名称" min-width="140">
      <template #default="{ row }">
        <span>{{ row.name }}</span>
        <div class="mono text-muted">{{ row.uid }}</div>
      </template>
    </el-table-column>

    <el-table-column label="K8s 版本" min-width="110">
      <template #default="{ row }">
        <span>{{ row.k8sVersion ?? '-' }}</span>
      </template>
    </el-table-column>

    <el-table-column label="缓存健康" min-width="120">
      <template #default="{ row }">
        <el-tag :type="healthTagType(row.healthStatus) as any">
          {{ healthText(row.healthStatus) }}
        </el-tag>
        <div v-if="row.healthStatusReason" class="mono text-muted">
          {{ row.healthStatusReason }}
        </div>
      </template>
    </el-table-column>

    <el-table-column label="导入状态" min-width="100">
      <template #default="{ row }">
        <span>{{ importText(row.importStatus) }}</span>
      </template>
    </el-table-column>

    <el-table-column label="同步异常" min-width="100">
      <template #default="{ row }">
        <el-tag v-if="syncIssueCount(row) > 0" type="danger">
          {{ syncIssueCount(row) }}
        </el-tag>
        <span v-else>0</span>
      </template>
    </el-table-column>

    <el-table-column label="缓存对象" min-width="110">
      <template #default="{ row }">
        <span>{{ row.cachedObjectCount ?? 0 }}</span>
      </template>
    </el-table-column>

    <el-table-column label="最近全量同步" min-width="160">
      <template #default="{ row }">
        <span>{{ lastFullSync(row) }}</span>
      </template>
    </el-table-column>

    <el-table-column label="apiserver" min-width="160">
      <template #default="{ row }">
        <span class="mono">{{ row.apiServerHost ?? '-' }}</span>
      </template>
    </el-table-column>

    <el-table-column fixed="right" label="操作" min-width="260">
      <template #default="{ row }">
        <div class="cluster-actions">
          <el-button
            :loading="isRunning(row, 'cluster-sync-restart')"
            size="small"
            text
            @click="emit('action', 'cluster-sync-restart', row.uid)"
          >
            重启全量同步
          </el-button>
          <el-button
            :loading="isRunning(row, 'cluster-ping')"
            size="small"
            text
            @click="emit('action', 'cluster-ping', row.uid)"
          >
            检测连通性
          </el-button>
        </div>
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped>
.mono {
  font-family: var(--el-font-family-mono, monospace);
}

.text-muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.cluster-actions {
  display: flex;
  gap: 4px;
  align-items: center;
}
</style>
