<script setup lang="ts">
/**
 * 节点 Pod 分布柱状图（对齐原版 v4.3.7.1 NodePodChart）。
 *
 * 原版 Chart.js：labels = nodeName（空 ⇒ unknown）、柱子同资源计数图、
 * x 轴标签最多旋转 45°、tooltip 「N 个容器组」。
 * 复刻用仓内 @kubuddy/plugins/echarts 实现同样语义（无新依赖）。
 */
import type { EchartsUIType } from '@kubuddy/plugins/echarts';

import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { EchartsUI, useEcharts } from '@kubuddy/plugins/echarts';

import { HOME_TEXT } from '../constants';

defineOptions({ name: 'NodePodChart' });

const props = withDefaults(
  defineProps<{
    data: NodePodItem[] | null;
    error?: boolean;
    loading?: boolean;
  }>(),
  { error: false, loading: false },
);

const emit = defineEmits<{ (e: 'retry'): void }>();

export interface NodePodItem {
  count?: number;
  nodeName?: string;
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
  const labels = list.map((item) => `${item.nodeName || 'unknown'}`);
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
        name: HOME_TEXT.nodePodDataset,
        type: 'bar',
      },
    ],
    tooltip: {
      axisPointer: { type: 'shadow' },
      formatter: (params: any) =>
        HOME_TEXT.nodePodTooltip(params?.[0]?.value ?? 0),
      trigger: 'axis',
    },
    xAxis: {
      axisLabel: { fontSize: 10, rotate: 45 },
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
  <div class="node-pod-chart" data-testid="dashboard-node-pod-chart">
    <div class="chart-title">{{ HOME_TEXT.nodePodDistribution }}</div>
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
