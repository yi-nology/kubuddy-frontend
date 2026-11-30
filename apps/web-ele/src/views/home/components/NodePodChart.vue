<script setup lang="ts">
/**
 * 节点 Pod 分布柱状图（对齐原版 NodePodChart 组件）。
 *
 * 原版 Chart.js：labels = nodeName、tooltip 「N pods」、
 * 颜色 rgba(15,190,143,.6)、x 轴 maxRotation 45、y 轴从 0 起整数刻度。
 */
import type { EchartsUIType } from '@kubuddy/plugins/echarts';

import { nextTick, onMounted, ref, watch } from 'vue';

import { EchartsUI, useEcharts } from '@kubuddy/plugins/echarts';

import { HOME_TEXT } from '../constants';

export interface NodePodItem {
  count?: number;
  nodeName?: string;
}

const props = defineProps<{
  data: NodePodItem[] | null;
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
          borderColor: 'rgba(15, 190, 143, 1)',
          borderRadius: 4,
          borderWidth: 1,
          color: 'rgba(15, 190, 143, 0.6)',
        },
        name: 'Pods',
        type: 'bar',
      },
    ],
    tooltip: { axisPointer: { type: 'shadow' }, trigger: 'axis' },
    xAxis: {
      axisLabel: { fontSize: 10, rotate: 45 },
      axisTick: { alignWithLabel: true },
      data: list.map((d) => d.nodeName || 'unknown'),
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
  <div class="node-pod-chart" data-testid="dashboard-node-pod-chart">
    <div class="chart-title">{{ HOME_TEXT.nodePodDistribution }}</div>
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
.node-pod-chart {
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
