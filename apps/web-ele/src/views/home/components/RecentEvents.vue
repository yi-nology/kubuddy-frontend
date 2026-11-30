<script setup lang="ts">
import type { CacheItem } from '../helpers';

/**
 * 最近事件列表（对齐原版 RecentEvents 组件）。
 *
 * 原版四态占位：loading → 「加载中...」/ error → 「该模块数据加载失败」
 * / 都没有 → 「暂无最近事件」。
 * 「原因」列是标签：Warning ⇒ danger，其余 ⇒ info。
 * 行点击跳 involvedObject 指向的对象详情页。
 */
import { HOME_TEXT } from '../constants';
import { formatDateTime, objectDetailPath } from '../helpers';

const props = defineProps<{
  error: boolean;
  items: CacheItem[];
  loading: boolean;
}>();

const emit = defineEmits<{ (e: 'navigate', path: string): void }>();

function isWarning(row: CacheItem): boolean {
  return row?.data?.type === 'Warning';
}

function onRowClick(row: CacheItem) {
  const obj = row?.data?.involvedObject;
  if (!obj?.name) return;
  const path = objectDetailPath({
    apiVersion: obj.apiVersion,
    clusterId: row?.clusterId,
    kind: obj.kind,
    name: obj.name,
    namespace: obj.namespace,
  });
  if (path) emit('navigate', path);
}
</script>

<template>
  <div class="recent-events" data-testid="dashboard-recent-events">
    <div class="section-title">{{ HOME_TEXT.recentEvents }}</div>
    <el-table
      v-if="props.items.length > 0"
      :data="props.items"
      size="small"
      stripe
      style="width: 100%"
      @row-click="onRowClick"
    >
      <el-table-column :label="HOME_TEXT.reason" width="120">
        <template #default="{ row }">
          <el-tag
            :class="{ 'event-warning': isWarning(row) }"
            :type="isWarning(row) ? 'danger' : 'info'"
            size="small"
          >
            {{ row?.data?.reason || '-' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="HOME_TEXT.message"
        min-width="240"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row?.data?.message || '-' }}</template>
      </el-table-column>
      <el-table-column :label="HOME_TEXT.time" width="160">
        <template #default="{ row }">
          {{
            formatDateTime(
              row?.data?.lastTimestamp ||
                row?.data?.metadata?.creationTimestamp,
            )
          }}
        </template>
      </el-table-column>
    </el-table>
    <div v-else-if="props.loading" class="list-placeholder">
      {{ HOME_TEXT.loading }}
    </div>
    <div v-else-if="props.error" class="list-placeholder">
      {{ HOME_TEXT.loadFailed }}
    </div>
    <div v-else class="list-placeholder">{{ HOME_TEXT.noRecentEvents }}</div>
  </div>
</template>

<style scoped>
.recent-events {
  padding: 16px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.section-title {
  margin-bottom: 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

:deep(.el-table__body tr) {
  cursor: pointer;
}

.list-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.event-warning {
  font-weight: 600;
}
</style>
