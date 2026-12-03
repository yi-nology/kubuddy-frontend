<script setup lang="ts">
/**
 * 迷你趋势线（对齐原版 KbSparkline：Chart.js line，隐藏坐标轴，面积填充）。
 *
 * 原版：div.kb-sparkline[data-points]
 *   ├ canvas（>= 2 个数据点时）
 *   └ span.kb-sparkline__empty（不足 2 点 ⇒ 「—」）
 */
import type { EchartsUIType } from '@kubuddy/plugins/echarts';

import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { EchartsUI, useEcharts } from '@kubuddy/plugins/echarts';

defineOptions({ name: 'KbSparkline' });

const props = withDefaults(
  defineProps<{
    emptyText?: string;
    max?: number;
    points: number[];
    testId?: string;
  }>(),
  { emptyText: '—', max: 0, testId: 'kb-sparkline' },
);

const chartRef = ref<EchartsUIType>(undefined);
const { renderEcharts } = useEcharts(chartRef);

const hasEnough = computed(() => props.points.length >= 2);
const yMax = computed(() =>
  props.max > 0 ? props.max : Math.max(1, ...props.points),
);

function render() {
  if (!hasEnough.value) return;
  void renderEcharts({
    animation: false,
    grid: { bottom: 0, left: 0, right: 0, top: 0 },
    series: [
      {
        areaStyle: { color: 'rgba(59, 130, 246, 0.12)' },
        data: props.points,
        lineStyle: { color: 'var(--kb-color-accent)', width: 1.5 },
        showSymbol: false,
        smooth: 0.35,
        type: 'line',
      },
    ],
    tooltip: { show: false },
    xAxis: { show: false, type: 'category' },
    yAxis: { max: yMax.value, min: 0, show: false, type: 'value' },
  });
}

onMounted(() => nextTick(render));
watch(
  () => [props.points.length, props.max],
  () => nextTick(render),
);
watch(
  () => props.points,
  () => nextTick(render),
  { deep: true },
);
</script>

<template>
  <div class="kb-sparkline" :data-points="points.length" :data-testid="testId">
    <EchartsUI v-if="hasEnough" ref="chartRef" height="40px" />
    <span v-else class="kb-sparkline__empty">{{ emptyText }}</span>
  </div>
</template>
