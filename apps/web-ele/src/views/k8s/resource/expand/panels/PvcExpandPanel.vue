<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * PersistentVolumeClaim 行展开面板（原版 PvcExpandedRow-Be366X6o.js，
 * 面板 class `pvc-expand-panel`）。
 *
 * 区块：概览 / 访问模式（规格 §4）。
 * ⚠️ spec 与 status 两组 accessModes **独立取**，不互相回落。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { rawOf } from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'PvcExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const phase = computed(() => raw.value?.status?.phase ?? '');

const phaseText = computed(() => {
  if (phase.value === 'Bound') return '已绑定';
  if (phase.value === 'Lost') return '已丢失';
  if (phase.value === 'Pending') return '等待中';
  return phase.value || '-';
});

const phaseTone = computed(() => {
  if (phase.value === 'Bound') return 'success';
  if (phase.value === 'Lost') return 'danger';
  if (phase.value === 'Pending') return 'warning';
  return 'info';
});

const storageClass = computed(() => raw.value?.spec?.storageClassName ?? '');
const volumeName = computed(() => raw.value?.spec?.volumeName ?? '');
const requested = computed(
  () => raw.value?.spec?.resources?.requests?.storage ?? '',
);
const capacity = computed(() => raw.value?.status?.capacity?.storage ?? '');

const isBlock = computed(() => raw.value?.spec?.volumeMode === 'Block');

const specAccessModes = computed(() => {
  const list = raw.value?.spec?.accessModes;
  return Array.isArray(list) ? list : [];
});
const statusAccessModes = computed(() => {
  const list = raw.value?.status?.accessModes;
  return Array.isArray(list) ? list : [];
});
</script>

<template>
  <div class="kb-expand-panel pvc-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="状态">
        <el-tag class="text-mono" effect="dark" size="small" :type="phaseTone">
          {{ phaseText }}
        </el-tag>
      </ExpandField>
      <ExpandField label="存储类" mono>{{ storageClass || '-' }}</ExpandField>
      <ExpandField label="存储卷类型">
        <el-tag
          class="text-mono"
          effect="plain"
          size="small"
          :type="isBlock ? 'warning' : 'primary'"
        >
          {{ isBlock ? '存储块' : '文件系统' }}
        </el-tag>
      </ExpandField>
      <ExpandField label="存储卷" mono>
        {{ volumeName || '未绑定' }}
      </ExpandField>
      <ExpandField full label="请求 / 实际容量">
        <div class="pvc-storage">
          <div class="pvc-storage-item">
            <span class="pvc-storage-label">请求容量</span>
            <span class="pvc-storage-value text-mono">{{
              requested || '-'
            }}</span>
          </div>
          <div class="pvc-storage-item">
            <span class="pvc-storage-label">容量</span>
            <span class="pvc-storage-value text-mono">{{
              capacity || '-'
            }}</span>
          </div>
        </div>
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="访问模式">
      <template #icon><PanelIcon name="discount" /></template>
      <div class="pvc-section">
        <div class="pvc-section-row">
          <span class="pvc-section-label">spec</span>
          <template v-if="specAccessModes.length > 0">
            <el-tag
              v-for="mode in specAccessModes"
              :key="`s-${mode}`"
              class="text-mono pvc-chip"
              effect="plain"
              size="small"
              type="primary"
            >
              {{ mode }}
            </el-tag>
          </template>
          <span v-else class="pvc-muted">-</span>
        </div>
        <div class="pvc-section-row">
          <span class="pvc-section-label">status</span>
          <template v-if="statusAccessModes.length > 0">
            <el-tag
              v-for="mode in statusAccessModes"
              :key="`st-${mode}`"
              class="text-mono pvc-chip"
              effect="plain"
              size="small"
              type="success"
            >
              {{ mode }}
            </el-tag>
          </template>
          <span v-else class="pvc-muted">-</span>
        </div>
      </div>
    </ExpandCard>
  </div>
</template>

<style scoped>
.pvc-storage {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pvc-storage-item {
  display: flex;
  gap: 8px;
  align-items: baseline;
}

.pvc-storage-label {
  flex: 0 0 auto;
  min-width: 56px;
  color: var(--el-text-color-secondary);
}

.pvc-storage-value {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.pvc-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pvc-section-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.pvc-section-label {
  flex: 0 0 52px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pvc-chip {
  margin: 0;
}

.pvc-muted {
  color: var(--el-text-color-secondary);
}
</style>
