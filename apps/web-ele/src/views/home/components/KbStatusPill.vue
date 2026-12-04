<script setup lang="ts">
/**
 * 状态胶囊（对齐原版 design-system 的 KbStatusPill）。
 *
 * 原版：span.kb-status-pill.kb-status-pill--{tone}.kb-status-pill--{size}
 *   └ span.kb-status-pill__dot（dot 为真时）+ 文案
 */
defineOptions({ name: 'KbStatusPill' });

defineProps<{
  /** 是否展示前置圆点。 */
  dot?: boolean;
  /** 尺寸。 */
  size?: 'md' | 'sm';
  /** 语气（决定底色与文字色）。 */
  tone?: 'danger' | 'info' | 'neutral' | 'success' | 'warning';
}>();
</script>

<template>
  <span
    class="kb-status-pill"
    :class="[
      `kb-status-pill--${tone ?? 'neutral'}`,
      `kb-status-pill--${size ?? 'md'}`,
    ]"
  >
    <span v-if="dot" class="kb-status-pill__dot"></span>
    <slot></slot>
  </span>
</template>
