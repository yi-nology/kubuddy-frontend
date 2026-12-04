<script setup lang="ts">
/**
 * 「缓存资源」表（逐字移植原版 v4.3.7.1 `CacheResourceTable-DJad3tZE.js`）。
 *
 * 结构：左三列固定（资源类型 / 同步方式 / 轮询间隔），其后**每个集群一列** ——
 * 列头是集群名，格子里是该资源在该集群的「全量同步 / 增量同步」两个状态标签 +
 * 缓存对象数；该集群没有这条同步任务时显示 `-`。
 *
 * 数据来源（都在诊断接口的既有字段里，后端不加字段）：
 *   · 资源清单 ← `cacheResources`（ConfigClusterSync.cacheResources 的诊断视图）；
 *   · 每集群状态 ← `clusters[].syncTasks`，按 `apiGroup/resource` 对齐。
 */
import { computed } from 'vue';

import {
  resourceLabel,
  SYNC_STATUS_TAG,
  SYNC_STATUS_TEXT,
  syncTypeTagType,
  syncTypeText,
} from '#/utils/diagnostics-format';

defineOptions({ name: 'HealthCacheResourceTable' });

const props = defineProps<{
  cacheResources: any[];
  clusters: any[];
  loading?: boolean;
}>();

const rows = computed(() =>
  (props.cacheResources ?? []).map((item: any) => {
    const label = resourceLabel(item?.apiGroup, item?.resource);
    const byCluster: Record<string, any> = {};
    for (const cluster of props.clusters ?? []) {
      const task = (cluster?.syncTasks ?? []).find(
        (candidate: any) =>
          resourceLabel(candidate?.apiGroup, candidate?.resource) === label,
      );
      if (task) {
        byCluster[cluster.uid] = task;
      }
    }
    return {
      apiGroup: item?.apiGroup,
      byCluster,
      label,
      pollingIntervalInMinutes: item?.pollingIntervalInMinutes ?? 0,
      resource: item?.resource,
      syncType: item?.syncType,
    };
  }),
);

function statusText(status?: string): string {
  return SYNC_STATUS_TEXT[status ?? ''] ?? (status || '-');
}

function statusTagType(status?: string): string {
  return SYNC_STATUS_TAG[status ?? ''] ?? 'info';
}
</script>

<template>
  <el-table v-loading="loading" :data="rows" border height="100%" size="small">
    <el-table-column fixed="left" label="资源类型" min-width="200">
      <template #default="{ row }">
        <span>{{ row.label }}</span>
      </template>
    </el-table-column>

    <el-table-column label="同步方式" min-width="100">
      <template #default="{ row }">
        <el-tag :type="syncTypeTagType(row.syncType) as any">
          {{ syncTypeText(row.syncType) }}
        </el-tag>
      </template>
    </el-table-column>

    <el-table-column label="轮询间隔" min-width="110">
      <template #default="{ row }">
        <span v-if="row.pollingIntervalInMinutes > 0">
          {{ row.pollingIntervalInMinutes }} min
        </span>
        <span v-else>-</span>
      </template>
    </el-table-column>

    <el-table-column
      v-for="cluster in clusters"
      :key="cluster.uid"
      :label="cluster.name || cluster.uid"
      min-width="200"
    >
      <template #default="{ row }">
        <div v-if="row.byCluster[cluster.uid]" class="cache-task">
          <el-tag
            :type="
              statusTagType(row.byCluster[cluster.uid].fullSyncStatus) as any
            "
          >
            {{ statusText(row.byCluster[cluster.uid].fullSyncStatus) }}
          </el-tag>
          <el-tag
            :type="
              statusTagType(
                row.byCluster[cluster.uid].incrementalSyncStatus,
              ) as any
            "
          >
            {{ statusText(row.byCluster[cluster.uid].incrementalSyncStatus) }}
          </el-tag>
          <span class="mono cache-count">
            {{ row.byCluster[cluster.uid].objectCount ?? 0 }}
          </span>
        </div>
        <div v-else>-</div>
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped>
.cache-task {
  display: flex;
  gap: 6px;
  align-items: center;
}

.cache-count {
  font-family: var(--el-font-family-mono, monospace);
}

.mono {
  font-family: var(--el-font-family-mono, monospace);
}
</style>
