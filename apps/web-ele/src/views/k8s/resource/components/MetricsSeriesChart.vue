<script setup lang="ts">
/**
 * 监控曲线（对应原版 MetricsScraperChartCpu-Ceb3xFv5.js /
 * MetricsScraperChartMemory-FoXfRxy2.js 两个 Chart.js 折线图）。
 *
 * 对齐要点：
 *   - 单条折线、高度 60px、tension 0.3（对应 ECharts 的 smooth 0.3）；
 *   - 区域填充 backgroundColor = 主色 30% 透明度；
 *   - 点数 ≤ 2 时才画数据点（原版 pointRadius = series.length > 2 ? 0 : 3）；
 *   - 纵轴从 0 起、隐藏图例；
 *   - CPU 纵轴「CPU（核）」原值；内存纵轴单位自适应 bytes→Ki→Mi→Gi→Ti→Pi
 *     （原版 while(max>1e3) 逐级折算，见 utils/quantity.ts 的 memoryAxisScale）。
 *
 * 渲染范式照抄 apps/web-ele/src/views/home/components/NodePodChart.vue
 * （EchartsUI + useEcharts + renderEcharts）。
 */
import type { EchartsUIType } from '@kubuddy/plugins/echarts';

import type { MetricsSample } from '#/constants/metrics';

import { nextTick, onMounted, ref, watch } from 'vue';

import { EchartsUI, useEcharts } from '@kubuddy/plugins/echarts';

import { memoryChartLabel, METRICS_CHART_TEXT } from '#/constants/metrics';
import { formatClock, memoryAxisScale } from '#/utils/quantity';

const props = defineProps<{
  kind: 'cpu' | 'memory';
  series: MetricsSample[];
}>();

const chartRef = ref<EchartsUIType>(undefined);
const { renderEcharts } = useEcharts(chartRef);

/** 折线主色（CPU 沿用原版 accent #0fbe8f，内存取原版 primary 蓝）。 */
function lineColor(): string {
  return props.kind === 'memory' ? '#3b82f6' : '#0fbe8f';
}

function areaColor(): string {
  return props.kind === 'memory'
    ? 'rgba(59, 130, 246, 0.3)'
    : 'rgba(15, 190, 143, 0.3)';
}

/**
 * 纵轴单位（原版两图各自的 label）：
 *   - CPU：固定「CPU（核）」，数值原样；
 *   - 内存：按序列最大值自适应 bytes→Ki→Mi→Gi→Ti→Pi，数值除以倍数。
 */
function axisScale(): { label: string; value: number } {
  if (props.kind !== 'memory') return { label: '', value: 1 };
  return memoryAxisScale((props.series ?? []).map((d) => d.value));
}

/** 纵轴文案。 */
function axisLabel(): string {
  if (props.kind === 'memory') return memoryChartLabel(axisScale().label);
  return METRICS_CHART_TEXT.cpu;
}

/** 内存按自适应倍数折算；CPU 原值即核数。 */
function convert(value: number): number {
  if (props.kind !== 'memory') return value;
  return value / axisScale().value;
}

function render() {
  const list = props.series ?? [];
  if (list.length === 0) return;
  const color = lineColor();
  void renderEcharts({
    animation: false,
    grid: { bottom: 2, containLabel: false, left: 2, right: 6, top: 6 },
    series: [
      {
        areaStyle: { color: areaColor() },
        data: list.map((d) => convert(d.value)),
        lineStyle: { color, width: 2 },
        showSymbol: list.length <= 2,
        smooth: 0.3,
        symbolSize: 3,
        type: 'line',
      },
    ],
    tooltip: { trigger: 'axis' },
    xAxis: {
      axisLabel: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      boundaryGap: false,
      data: list.map((d) => formatClock(d.ts_ms)),
      type: 'category',
    },
    yAxis: {
      axisLabel: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      min: 0,
      splitLine: { show: false },
      type: 'value',
    },
  });
}

onMounted(() => nextTick(render));
watch(
  () => props.series,
  () => nextTick(render),
  { deep: true },
);
</script>

<template>
  <div class="metrics-series-chart">
    <EchartsUI ref="chartRef" height="60px" />
    <span class="metrics-series-chart-label">{{ axisLabel() }}</span>
  </div>
</template>

<style scoped>
.metrics-series-chart {
  position: relative;
  height: 60px;
}

.metrics-series-chart-label {
  position: absolute;
  top: 0;
  left: 2px;
  font-size: 10px;
  color: var(--el-text-color-secondary);
  pointer-events: none;
}
</style>
