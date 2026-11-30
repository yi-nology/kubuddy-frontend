<script setup lang="ts">
/**
 * 资源对象计数柱状图（对齐原版 ResourceCountChart 组件）。
 *
 * 原版用 Chart.js 画 bar：
 *   labels = `${apiGroup || 'core'}/${resource}`、tooltip 「N objects」、
 *   legend 隐藏、y 轴从 0 起且整数刻度、柱子 rgba(64,158,255,.6) + 圆角 4。
 * 复刻用 vben 自带的 echarts 插件（@kubuddy/plugins/echarts）实现同样语义。
 */
import type { EchartsUIType } from '@kubuddy/plugins/echarts';

import { nextTick, onMounted, ref, watch } from 'vue';

import { EchartsUI, useEcharts } from '@kubuddy/plugins/echarts';

import { HOME_TEXT } from '../constants';

export interface CountItem {
  apiGroup?: string;
  count?: number;
  resource?: string;
}

const props = defineProps<{
  data: CountItem[] | null;
  loading: boolean;
}>();

const chartRef = ref<EchartsUIType>(undefined);
const { renderEcharts } = useEcharts(chartRef);

function hasData(): boolean {
  return Array.isArray(props.data) && props.data.length > 0;
}

function render() {
  if (!hasData()) return;
  const list = props.data ?? [];
  void renderEcharts({
    grid: { bottom: 8, containLabel: true, left: 8, right: 16, top: 16 },
    series: [
      {
        data: list.map((d) => d.count ?? 0),
        itemStyle: {
          borderColor: 'rgba(64, 158, 255, 1)',
          borderRadius: 4,
          borderWidth: 1,
          color: 'rgba(64, 158, 255, 0.6)',
        },
        name: 'Count',
        type: 'bar',
      },
    ],
    tooltip: { axisPointer: { type: 'shadow' }, trigger: 'axis' },
    xAxis: {
      axisLabel: { fontSize: 10, rotate: 45 },
      axisTick: { alignWithLabel: true },
      data: list.map((d) => `${d.apiGroup || 'core'}/${d.resource}`),
      type: 'category',
    },
    yAxis: {
      axisLabel: { fontSize: 10 },
      min: 0,
      minInterval: 1,
      type: 'value',
    },
  });
}

onMounted(() => nextTick(render));
watch(
  () => props.data,
  () => nextTick(render),
  { deep: true },
);
watch(
  () => props.loading,
  () => nextTick(render),
);
</script>

<template>
  <div
    class="resource-count-chart"
    data-testid="dashboard-resource-count-chart"
  >
    <div class="chart-title">{{ HOME_TEXT.resourceCount }}</div>
    <EchartsUI
      v-if="hasData()"
      ref="chartRef"
      class="chart-wrapper"
      height="200px"
    />
    <div v-else-if="loading" class="chart-placeholder">
      {{ HOME_TEXT.loading }}
    </div>
    <div v-else class="chart-placeholder">{{ HOME_TEXT.loadFailed }}</div>
  </div>
</template>

<style scoped>
.resource-count-chart {
  padding: 16px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.chart-title {
  margin-bottom: 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.chart-wrapper {
  height: 200px;
}

.chart-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 200px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
