<script setup lang="ts">
/**
 * 资源对象计数柱状图（对齐原版 v4.3.7.1 ResourceCountChart）。
 *
 * 原版 Chart.js：labels = `${apiGroup || 'core'}/${resource}`、
 * 柱子 rgba(accent, .35)（hover .55）、无描边、圆角 2、隐藏图例与网格、
 * y 轴从 0 起且整数刻度、tooltip 「N 个对象」。
 * 复刻用仓内 @kubuddy/plugins/echarts 实现同样语义（无新依赖）。
 */
import type { EchartsUIType } from '@kubuddy/plugins/echarts';

import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { EchartsUI, useEcharts } from '@kubuddy/plugins/echarts';

import { HOME_TEXT } from '../constants';

defineOptions({ name: 'ResourceCountChart' });

const props = withDefaults(
  defineProps<{
    data: CountItem[] | null;
    error?: boolean;
    loading?: boolean;
  }>(),
  { error: false, loading: false },
);

const emit = defineEmits<{ (e: 'retry'): void }>();

export interface CountItem {
  apiGroup?: string;
  count?: number;
  resource?: string;
}

const chartRef = ref<EchartsUIType>(undefined);
const { renderEcharts } = useEcharts(chartRef);

/** 只要有任一非零计数才算「有数据」（原版 p()）。 */
const hasData = computed(() =>
  (props.data ?? []).some((item) => (item?.count ?? 0) > 0),
);

function render() {
  if (!hasData.value) return;
  const list = props.data ?? [];
  const labels = list.map(
    (item) => `${item.apiGroup || 'core'}/${item.resource}`,
  );
  const values = list.map((item) => item.count ?? 0);
  void renderEcharts({
    grid: { bottom: 8, containLabel: true, left: 8, right: 16, top: 16 },
    series: [
      {
        barMaxWidth: 18,
        data: values,
        emphasis: { itemStyle: { color: 'rgba(59, 130, 246, 0.55)' } },
        itemStyle: {
          borderRadius: 2,
          color: 'rgba(59, 130, 246, 0.35)',
        },
        name: HOME_TEXT.resourceCountDataset,
        type: 'bar',
      },
    ],
    tooltip: {
      axisPointer: { type: 'shadow' },
      formatter: (params: any) =>
        HOME_TEXT.resourceCountTooltip(params?.[0]?.value ?? 0),
      trigger: 'axis',
    },
    xAxis: {
      axisLabel: { fontSize: 10 },
      axisTick: { alignWithLabel: true },
      data: labels,
      splitLine: { show: false },
      type: 'category',
    },
    yAxis: {
      axisLabel: { fontSize: 10 },
      min: 0,
      minInterval: 1,
      splitLine: { show: false },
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
</script>

<template>
  <div
    class="resource-count-chart"
    data-testid="dashboard-resource-count-chart"
  >
    <div class="chart-title">{{ HOME_TEXT.resourceCount }}</div>
    <div v-if="loading && !hasData" class="chart-placeholder">
      {{ HOME_TEXT.loading }}
    </div>
    <div v-else-if="error" class="chart-placeholder">
      <span>{{ HOME_TEXT.loadFailed }}</span>
      <el-button link type="primary" @click="emit('retry')">
        {{ HOME_TEXT.retry }}
      </el-button>
    </div>
    <div v-else-if="hasData" class="chart-wrapper">
      <EchartsUI ref="chartRef" height="200px" />
    </div>
    <div v-else class="chart-empty">
      <el-empty :description="HOME_TEXT.noData" :image-size="60">
        <template #default>
          <span class="chart-empty__hint">{{ HOME_TEXT.noDataHint }}</span>
        </template>
      </el-empty>
    </div>
  </div>
</template>
