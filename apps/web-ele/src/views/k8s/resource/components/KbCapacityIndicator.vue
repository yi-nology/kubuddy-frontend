<script setup lang="ts">
import { computed } from 'vue';

/**
 * 资源占用指示条（对齐原版 Indicator.vue：Indicator.vue_vue_type_style_index_0_lang-CaRM4xFA.js）。
 *
 * 原版口径：
 *   · 百分比 = round(usage / total * 1000) / 10（一位小数；total=0 时给 0%，文案给 --%）；
 *   · 明细 = [round(usage*precision)/precision / round(total*precision)/precision] + 后缀；
 *     ⚠️ precision 是**倍数**（原版语义）：CPU = 1000（三位小数）、内存 = 10（一位）、容器组 = 1。
 *   · 颜色分段：≤20 绿 / ≤40 绿 / ≤50 蓝 / ≤60 蓝 / ≤70 黄 / ≤80 黄 / ≤90 红 / 100 红；
 *   · 渲染是 el-progress（text-inside + stroke-width 18）+ 内嵌 label/百分比/明细。
 */
const props = withDefaults(
  defineProps<{
    label: string;
    precision?: number;
    suffix?: string;
    total: number;
    usage: number;
    width?: string;
  }>(),
  { precision: 1, suffix: '', width: '100%' },
);

/** 原版的分段配色（el-progress 的 color 数组）。 */
const COLOR_STEPS = [
  { color: 'var(--kb-progress-fill-success)', percentage: 20 },
  { color: 'var(--kb-progress-fill-success)', percentage: 40 },
  { color: 'var(--kb-progress-fill-primary)', percentage: 50 },
  { color: 'var(--kb-progress-fill-primary)', percentage: 60 },
  { color: 'var(--kb-progress-fill-warning)', percentage: 70 },
  { color: 'var(--kb-progress-fill-warning)', percentage: 80 },
  { color: 'var(--kb-progress-fill-danger)', percentage: 90 },
  { color: 'var(--kb-progress-fill-danger)', percentage: 100 },
];

const hasTotal = computed(() => props.total > 0);

const percentage = computed(() =>
  hasTotal.value ? Math.round((props.usage / props.total) * 1000) / 10 : 0,
);

const detail = computed(() => {
  if (!hasTotal.value) {
    return '-';
  }
  const p = props.precision;
  return `${Math.round(props.usage * p) / p}/${Math.round(props.total * p) / p}`;
});

const title = computed(
  () =>
    `${props.label} ${hasTotal.value ? `${percentage.value}%` : '--%'} [${detail.value}]${props.suffix}`,
);
</script>

<template>
  <div class="kb-capacity" :style="{ width: props.width }" :title="title">
    <el-progress
      class="node-capacity-progress"
      :color="COLOR_STEPS"
      :percentage="percentage"
      stroke-width="18"
      text-inside
    >
      <!--
        标签与百分比之间**不能有空白**：原版可见文本是「CPU12.1%」（无空格），
        模板里多一个换行 ⇒ innerText 变「CPU 12.1%」⇒ 与原版对不上。
      -->
      <span
        >{{ props.label
        }}<span class="node-capacity-percentage">{{
          hasTotal ? `${percentage}%` : '--%'
        }}</span
        ><span class="node-capacity-detail"
          >[{{ detail }}]{{ props.suffix }}</span
        ></span
      >
    </el-progress>
  </div>
</template>

<style scoped>
.kb-capacity {
  min-width: 0;
}

/*
 * 原版类名（Indicator.vue 的 node-capacity-*）保留，便于沿用原版 CSS。
 * 逐字对齐原版 Indicator-DsZwTfha.css：
 *   .node-capacity-detail { display:none } ⇒ 明细只留在 title 里，可见文本只有「CPU12.1%」；
 *   .node-capacity-percentage { display:inline-block; width:45px; text-align:right }。
 */
.node-capacity-percentage {
  display: inline-block;
  width: 45px;
  text-align: right;
}

.node-capacity-progress :deep(.el-progress-bar__innerText) {
  font-size: 12px;
  color: var(--el-text-color-primary);
}

.node-capacity-progress :deep(.el-progress-bar__inner) {
  text-align: left;
}

.node-capacity-progress :deep(.el-progress-bar__outer) {
  background-color: var(--el-color-primary-light-7);
}

.node-capacity-detail {
  display: none;
}
</style>
