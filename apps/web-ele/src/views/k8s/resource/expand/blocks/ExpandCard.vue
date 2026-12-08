<script setup lang="ts">
/**
 * 行展开卡片 —— 对齐原版 `el-card.expand-card`：
 *   头部 `div.expand-card-header`（el-icon + 中文标题），体 `div.expand-card-body`。
 *
 * · `variant` 对应原版的卡片形态：narrow / table / wide（默认不加修饰类）；
 * · `bodyClass` 用来挂原版的体区修饰类（`expand-card-body--2col` 等）；
 * · 图标走 `#icon` 插槽：本仓没有把 `@element-plus/icons-vue` 声明成依赖，
 *   `ElIconXxx` 这类名字只在 router/menu-adapter.ts 里映射过，
 *   不能用 `<component :is="'ElIconXxx'">` 解析。
 */
defineOptions({ name: 'ExpandCard' });

withDefaults(
  defineProps<{
    /** 体区附加类（原版：expand-card-body--2col / --wide / --table） */
    bodyClass?: string;
    /** 卡片标题（中文原文，逐字对齐原版） */
    title: string;
    /** 不包 expand-card-body（原版部分卡片把内容直接渲染在 el-card__body 里） */
    plain?: boolean;
    /** 卡片形态（原版 expand-card--narrow / --table / --wide） */
    variant?: '' | 'narrow' | 'table' | 'wide';
  }>(),
  { bodyClass: '', plain: false, variant: '' },
);
</script>

<template>
  <el-card
    class="expand-card"
    :class="variant ? `expand-card--${variant}` : ''"
    shadow="never"
  >
    <template #header>
      <div class="expand-card-header">
        <el-icon v-if="$slots.icon"><slot name="icon" /></el-icon>
        <span>{{ title }}</span>
      </div>
    </template>
    <slot v-if="plain" />
    <div v-else class="expand-card-body" :class="bodyClass">
      <slot />
    </div>
  </el-card>
</template>
