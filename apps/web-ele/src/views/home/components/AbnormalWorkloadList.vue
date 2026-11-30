<script setup lang="ts">
import type { CacheItem } from '../helpers';

/**
 * 异常工作负载列表（对齐原版 AbnormalWorkloadList 组件）。
 *
 * 原版四态占位（逐字取自 home.* i18n）：
 *   有数据 → 表格；否则 loading → 「加载中...」/ error → 「该模块数据加载失败」
 *   / 都没有 → 「所有工作负载运行正常」
 * 表格下方截断提示：「仅显示前 N 条」。
 *
 * 「原因」列按 kind 真实计算（helpers.workloadReason），不是写死文案。
 * 行点击跳该对象的详情页。
 */
import { HOME_TEXT } from '../constants';
import { objectDetailPath, tagTypeForKind, workloadReason } from '../helpers';

const props = defineProps<{
  error: boolean;
  items: CacheItem[];
  loading: boolean;
  truncated: boolean;
}>();

const emit = defineEmits<{ (e: 'navigate', path: string): void }>();

function kindOf(row: CacheItem): string {
  return row?.data?.kind || '-';
}

function reasonOf(row: CacheItem): string {
  return workloadReason(row?.data);
}

function onRowClick(row: CacheItem) {
  const d = row?.data;
  if (!d?.metadata) return;
  const path = objectDetailPath({
    apiVersion: d.apiVersion,
    clusterId: row?.clusterId,
    kind: d.kind,
    name: d.metadata.name,
    namespace: d.metadata.namespace,
  });
  if (path) emit('navigate', path);
}
</script>

<template>
  <div class="abnormal-workload-list" data-testid="dashboard-abnormal-list">
    <div class="section-title">{{ HOME_TEXT.abnormalWorkloads }}</div>
    <el-table
      v-if="props.items.length > 0"
      :data="props.items"
      size="small"
      stripe
      style="width: 100%"
      @row-click="onRowClick"
    >
      <el-table-column :label="HOME_TEXT.kind" width="120">
        <template #default="{ row }">
          <el-tag :type="tagTypeForKind(kindOf(row))" size="small">
            {{ kindOf(row) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        prop="data.metadata.name"
        :label="HOME_TEXT.name"
        min-width="160"
        show-overflow-tooltip
      />
      <el-table-column
        :label="HOME_TEXT.reason"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ reasonOf(row) }}</template>
      </el-table-column>
      <el-table-column
        prop="data.metadata.namespace"
        :label="HOME_TEXT.namespace"
        width="140"
      />
    </el-table>
    <div v-else-if="props.loading" class="list-placeholder">
      {{ HOME_TEXT.loading }}
    </div>
    <div v-else-if="props.error" class="list-placeholder">
      {{ HOME_TEXT.loadFailed }}
    </div>
    <div v-else class="list-placeholder">
      {{ HOME_TEXT.noAbnormalWorkloads }}
    </div>
    <div
      v-if="props.items.length > 0 && props.truncated"
      class="list-truncated"
    >
      {{ HOME_TEXT.onlyFirstN(props.items.length) }}
    </div>
  </div>
</template>

<style scoped>
.abnormal-workload-list {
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

.list-truncated {
  padding-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-align: center;
}
</style>
