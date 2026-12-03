<script setup lang="ts">
/**
 * 环形仪表盘（对齐原版 KbGauge：Chart.js doughnut，cutout 76%）。
 *
 * 原版：div.kb-gauge[.is-unavailable]
 *   ├ div.kb-gauge__ring
 *   │   ├ canvas（可用时）
 *   │   └ div.kb-gauge__center（value + label）
 *   └ div.kb-gauge__meta（用量文案 / 不可用文案）
 *
 * 复刻用仓内 @kubuddy/plugins/echarts 实现同语义（无新依赖）。
 */
import type { EchartsUIType } from '@kubuddy/plugins/echarts';

import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { EchartsUI, useEcharts } from '@kubuddy/plugins/echarts';

import { clampPercent } from '../helpers';

defineOptions({ name: 'KbGauge' });

const props = withDefaults(
  defineProps<{
    available?: boolean;
    detail?: string;
    label: string;
    percent: number;
    testId?: string;
    tone?: 'danger' | 'primary' | 'warning';
    unavailableText?: string;
  }>(),
  {
    available: true,
    detail: '',
    testId: 'kb-gauge',
    tone: 'primary',
    unavailableText: '',
  },
);

const chartRef = ref<EchartsUIType>(undefined);
const { renderEcharts } = useEcharts(chartRef);

/** 收敛到 0–100（原版 Math.max(0, Math.min(100, percent))）。 */
const percent = computed(() => clampPercent(props.percent) ?? 0);
const percentText = computed(() => `${percent.value.toFixed(1)}%`);

/** 色调 ⇒ 实际色值（原版 g()：tone 映射 theme 的 primary/warning/danger）。 */
const toneColor = computed(() => {
  if (props.tone === 'danger') return 'var(--el-color-danger)';
  if (props.tone === 'warning') return 'var(--el-color-warning)';
  return 'var(--kb-color-primary)';
});

function resolveColor(value: string): string {
  if (!value.startsWith('var(')) return value;
  const name = value.slice(4, -1).trim();
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return raw || '#395a8f';
}

function render() {
  if (!props.available) return;
  const filled = percent.value;
  const rest = Math.max(0, 100 - filled);
  void renderEcharts({
    animation: false,
    series: [
      {
        avoidLabelOverlap: false,
        data: [
          {
            itemStyle: { color: resolveColor(toneColor.value) },
            value: filled,
          },
          {
            itemStyle: { color: 'var(--kb-color-bg-inset)' },
            value: rest,
          },
        ],
        emphasis: { scale: false },
        hoverAnimation: false,
        label: { show: false },
        labelLine: { show: false },
        radius: ['76%', '100%'],
        silent: true,
        startAngle: 90,
        type: 'pie',
      },
    ],
    tooltip: { show: false },
  } as any);
}

onMounted(() => nextTick(render));
watch(
  () => [props.available, percent.value, props.tone],
  () => nextTick(render),
);
</script>

<template>
  <div
    class="kb-gauge"
    :class="{ 'is-unavailable': !available }"
    :data-testid="testId"
  >
    <div class="kb-gauge__ring">
      <EchartsUI
        v-if="available"
        ref="chartRef"
        height="112px"
        width="112px"
      />
      <div class="kb-gauge__center">
        <span class="kb-gauge__value">{{
          available ? percentText : '—'
        }}</span>
        <span class="kb-gauge__label">{{ label }}</span>
      </div>
    </div>
    <div class="kb-gauge__meta">
      <span v-if="available && detail">{{ detail }}</span>
      <span v-else-if="!available" class="kb-gauge__unavailable">{{
        unavailableText
      }}</span>
    </div>
  </div>
</template>
