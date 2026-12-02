<script setup lang="ts">
/**
 * 数据源提示条（逐字复刻原版 MetricsSourceHint-DCmhLQMk.js）。
 *
 * 原版语义：
 *   - 只有 `flavor === 'metrics-server'` 才渲染（metrics-scraper / prometheus 都不渲染）；
 *   - 两个按钮分别 emit installPrometheus / installScraper；
 *   - showScraper prop 默认 true，为 false 时不渲染第二个按钮。
 */
import type { MetricsFlavor } from '#/constants/metrics';

import { computed } from 'vue';

import { Download, Info } from '@kubuddy/icons';

import { METRICS_HINT_TEXT } from '#/constants/metrics';

const props = withDefaults(
  defineProps<{
    flavor?: MetricsFlavor;
    showScraper?: boolean;
  }>(),
  {
    flavor: null,
    showScraper: true,
  },
);

defineEmits<{
  installPrometheus: [];
  installScraper: [];
}>();

const visible = computed(() => props.flavor === 'metrics-server');
</script>

<template>
  <div v-if="visible" class="metrics-source-hint">
    <el-icon class="metrics-source-hint__icon">
      <Info />
    </el-icon>
    <div class="metrics-source-hint__body">
      <div class="metrics-source-hint__title">
        {{ METRICS_HINT_TEXT.historyTitle }}
      </div>
      <div class="metrics-source-hint__desc">
        {{ METRICS_HINT_TEXT.historyHint }}
      </div>
    </div>
    <div class="metrics-source-hint__actions">
      <el-button plain type="primary" @click="$emit('installPrometheus')">
        <Download class="btn-icon" :size="14" />
        {{ METRICS_HINT_TEXT.installProm }}
      </el-button>
      <el-button
        v-if="showScraper"
        plain
        type="primary"
        @click="$emit('installScraper')"
      >
        <Download class="btn-icon" :size="14" />
        {{ METRICS_HINT_TEXT.installScraper }}
      </el-button>
    </div>
  </div>
</template>

<style scoped>
.metrics-source-hint {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 12px;
  margin-top: 12px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.metrics-source-hint__icon {
  flex: 0 0 auto;
  margin-top: 2px;
  font-size: 16px;
  color: var(--el-color-primary);
}

.metrics-source-hint__body {
  flex: 1 1 auto;
  min-width: 0;
}

.metrics-source-hint__title {
  margin-bottom: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.metrics-source-hint__desc {
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.metrics-source-hint__actions {
  display: flex;
  flex: 0 0 auto;
  gap: 8px;
  align-items: center;
}

.btn-icon {
  margin-right: 4px;
}
</style>
