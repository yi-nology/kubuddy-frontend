<script setup lang="ts">
/**
 * 集群卡片（对齐原版 ClusterCard 组件）。
 *
 * 原版：div.cluster-card（选中加 .cluster-card--selected）
 *   └ div.cluster-card__header
 *       ├ span.cluster-card__name
 *       └ span.cluster-card__health.health-badge--{error|ready|unknown}
 *   └ div.cluster-card__version
 */
import { computed } from 'vue';

import { HOME_TEXT } from '../constants';

const props = defineProps<{
  clusterId: string;
  clusterName: string;
  clusterVersion: string;
  /** error / ready / unknown */
  healthStatus: string;
  isSelected: boolean;
}>();

const emit = defineEmits<{ (e: 'select'): void }>();

const healthClass = computed(() => {
  if (props.healthStatus === 'error') return 'health-badge--error';
  if (props.healthStatus === 'ready') return 'health-badge--ready';
  return 'health-badge--unknown';
});

const healthText = computed(() => {
  if (props.healthStatus === 'error') return HOME_TEXT.unhealthy;
  if (props.healthStatus === 'ready') return HOME_TEXT.healthy;
  return HOME_TEXT.unknown;
});
</script>

<template>
  <div
    class="cluster-card"
    :class="{ 'cluster-card--selected': isSelected }"
    data-testid="dashboard-cluster-card"
    @click="emit('select')"
  >
    <div class="cluster-card__header">
      <span class="cluster-card__name">{{ clusterName }}</span>
      <span class="cluster-card__health" :class="healthClass">
        {{ healthText }}
      </span>
    </div>
    <div class="cluster-card__version">{{ clusterVersion }}</div>
  </div>
</template>

<style scoped>
.cluster-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 180px;
  padding: 16px;
  cursor: pointer;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  transition: all 0.2s;
}

.cluster-card:hover {
  border-color: var(--el-color-primary);
}

.cluster-card--selected {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary);
}

.cluster-card__header {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

.cluster-card__name {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.cluster-card__version {
  font-family: monospace;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.cluster-card__health {
  flex-shrink: 0;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  border-radius: 999px;
}

.health-badge--ready {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.health-badge--error {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.health-badge--unknown {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}
</style>
