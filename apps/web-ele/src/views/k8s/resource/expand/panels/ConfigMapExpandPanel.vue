<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * ConfigMap 行展开面板（原版 ConfigMapExpandedRow-gtTpN9U_.js，
 * 面板 class `cm-expand-panel`）。
 *
 * 区块：概览 / 数据预览（规格 §3）。
 * ⚠️ 数据预览显示**完整 value**（写进 title，视觉上靠 expand.css 单行省略），
 *    大小只统计 data（不含 binaryData）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  cmBinaryCount,
  cmData,
  cmDataCount,
  cmSizeBytes,
  formatBytes,
  rawOf,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'ConfigMapExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const dataEntries = computed(() => cmDataCount(raw.value));
const binaryEntries = computed(() => cmBinaryCount(raw.value));
const size = computed(() => formatBytes(cmSizeBytes(raw.value)));
const entries = computed(() => {
  const obj = cmData(raw.value);
  return Object.entries(obj).map(([key, value]) => ({ key, value }));
});
</script>

<template>
  <div class="kb-expand-panel cm-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="数据条目" mono>{{ dataEntries }}</ExpandField>
      <ExpandField label="二进制" mono>{{ binaryEntries }}</ExpandField>
      <ExpandField label="大小" mono>{{ size }}</ExpandField>
    </ExpandCard>

    <ExpandCard plain title="数据预览" variant="wide">
      <template #icon><PanelIcon name="key" /></template>
      <div v-if="entries.length > 0" class="cm-preview">
        <div v-for="entry in entries" :key="entry.key" class="cm-row">
          <div class="cm-key text-mono">{{ entry.key }}</div>
          <div class="cm-value text-mono" :title="entry.value">
            {{ entry.value }}
          </div>
        </div>
      </div>
      <el-empty v-else description="暂无数据" :image-size="48" />
    </ExpandCard>
  </div>
</template>
