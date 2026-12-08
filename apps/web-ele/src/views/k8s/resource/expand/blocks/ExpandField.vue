<script setup lang="ts">
/**
 * 行展开的字段行 —— 对齐原版 `div.expand-field`：
 *   `span.expand-field-label`（中文标签）+ `span.expand-field-value`（值）。
 *
 * · `full` = 原版 `expand-field--full`（整行字段，如 PVC 的「请求 / 实际容量」）；
 * · `mono` = 值用等宽字体（原版大量值带 `text-mono`）；
 * · 不传默认插槽时渲染 `-`（原版空值就是 `-`）。
 */
defineOptions({ name: 'ExpandField' });

withDefaults(
  defineProps<{
    /** 整行字段（跨两列） */
    full?: boolean;
    /** 中文标签（逐字对齐原版） */
    label: string;
    /** 值用等宽字体 */
    mono?: boolean;
  }>(),
  { full: false, mono: false },
);
</script>

<template>
  <div class="expand-field" :class="{ 'expand-field--full': full }">
    <span class="expand-field-label">{{ label }}</span>
    <span class="expand-field-value" :class="{ 'text-mono': mono }">
      <slot>-</slot>
    </span>
  </div>
</template>
