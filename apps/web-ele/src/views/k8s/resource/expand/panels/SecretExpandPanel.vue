<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Secret 行展开面板（原版 SecretPreviewRow-CH590_lW.js，面板 class `secret-expand-panel`）。
 *
 * 区块：概览 / 数据预览（规格 §7）。
 * ⚠️ 与 ConfigMap 不同：Secret **只显示 key + 长度**，不显示明文值；
 *    binaryData 完全不涉及（无二进制计数）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  rawOf,
  secretData,
  secretDataCount,
  secretLengthText,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'SecretExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const secretType = computed(() => raw.value?.type || '');
const dataCount = computed(() => secretDataCount(raw.value));
const entries = computed(() => {
  const obj = secretData(raw.value);
  return Object.entries(obj).map(([key, value]) => ({
    key,
    length: secretLengthText(value),
  }));
});
</script>

<template>
  <div class="kb-expand-panel secret-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="类型" mono>{{ secretType || '-' }}</ExpandField>
      <ExpandField label="数据条目" mono>{{ dataCount }}</ExpandField>
    </ExpandCard>

    <ExpandCard plain title="数据预览" variant="wide">
      <template #icon><PanelIcon name="key" /></template>
      <div v-if="entries.length > 0" class="secret-preview">
        <div v-for="entry in entries" :key="entry.key" class="secret-row">
          <div class="secret-key text-mono" :title="entry.key">
            {{ entry.key }}
          </div>
          <div class="secret-length text-mono">{{ entry.length }}</div>
        </div>
      </div>
      <el-empty v-else description="暂无数据" :image-size="48" />
    </ExpandCard>
  </div>
</template>
