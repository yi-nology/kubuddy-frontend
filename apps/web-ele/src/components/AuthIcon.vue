<script setup lang="ts">
/**
 * auth 列表页用到的 Element Plus 图标。
 *
 * 为什么不用图标包：原版这几处是 Element Plus 的 `el-icon-refresh / -operation /
 * -search / -check / -close`，本仓没有直接把 `@element-plus/icons-vue` 声明成依赖。
 * 这里内联的是**原版产物里的同一份 path**（逐字取自 30896 的 DOM），保证图形一致。
 */
/** 图标名（与原版 el-icon-* 对应）。 */
export type AuthIconName =
  | 'check'
  | 'close'
  | 'operation'
  | 'refresh'
  | 'search';

const props = withDefaults(
  defineProps<{
    color?: string;
    name: AuthIconName;
    size?: number | string;
  }>(),
  { color: 'currentColor', size: 18 },
);

const PATHS = {
  check:
    'M406.656 706.944 195.84 496.256a32 32 0 1 0-45.248 45.248l256 256 512-512a32 32 0 0 0-45.248-45.248L406.592 706.944z',
  close:
    'M764.288 214.592 512 466.88 259.712 214.592a31.936 31.936 0 0 0-45.12 45.12L466.752 512 214.528 764.224a31.936 31.936 0 1 0 45.12 45.184L512 557.184l252.288 252.288a31.936 31.936 0 0 0 45.12-45.12L557.12 512.064l252.288-252.352a31.936 31.936 0 1 0-45.12-45.184z',
  operation:
    'M389.44 768a96.064 96.064 0 0 1 181.12 0H896v64H570.56a96.064 96.064 0 0 1-181.12 0H128v-64zm192-288a96.064 96.064 0 0 1 181.12 0H896v64H762.56a96.064 96.064 0 0 1-181.12 0H128v-64zm-320-288a96.064 96.064 0 0 1 181.12 0H896v64H442.56a96.064 96.064 0 0 1-181.12 0H128v-64z',
  refresh:
    'M771.776 794.88A384 384 0 0 1 128 512h64a320 320 0 0 0 555.712 216.448H654.72a32 32 0 1 1 0-64h149.056a32 32 0 0 1 32 32v148.928a32 32 0 1 1-64 0v-50.56zM276.288 295.616h92.992a32 32 0 0 1 0 64H220.16a32 32 0 0 1-32-32V178.56a32 32 0 0 1 64 0v50.56A384 384 0 0 1 896.128 512h-64a320 320 0 0 0-555.776-216.384z',
  search:
    'm795.904 750.72 124.992 124.928a32 32 0 0 1-45.248 45.248L750.656 795.904a416 416 0 1 1 45.248-45.248zM480 832a352 352 0 1 0 0-704 352 352 0 0 0 0 704',
} as const;
</script>

<template>
  <el-icon :color="props.color" :size="props.size">
    <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
      <path fill="currentColor" :d="PATHS[props.name]" />
    </svg>
  </el-icon>
</template>
