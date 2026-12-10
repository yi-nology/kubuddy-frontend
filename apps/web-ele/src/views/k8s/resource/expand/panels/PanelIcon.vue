<script setup lang="ts">
/**
 * 面板卡片头图标 —— 原版用的是 `ElIconXxx`（@element-plus/icons-vue）。
 *
 * ⚠️ 本仓**没有**该依赖（`ElIconXxx` 只在 router/menu-adapter.ts 里映射过），
 *    不能用 `<component :is="'ElIconXxx'">` 解析 ⇒ 这里给一份手写的内联 svg
 *    （单 path，多子路径画完一个图形），尺寸 12–14px、`aria-hidden="true"`。
 *
 * 只做「形状」不做「品牌」：同一图形在卡片头上出现一次即可。
 */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    /** 图标名（见 ICON_PATHS）。 */
    name: string;
    /** 边长（px）。 */
    size?: number;
  }>(),
  { size: 13 },
);

/** 24×24 视框、单 path（多子路径）的描边图标。 */
const ICON_PATHS: Record<string, string> = {
  bell: 'M6 9a6 6 0 1112 0c0 5 2 6 2 6H4s2-1 2-6zM10 20a2 2 0 004 0',
  box: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4 7.5l8 4.5 8-4.5M12 12v9',
  chart: 'M4 20h16M7 20v-6M12 20V6M17 20v-9',
  chat: 'M4 5h16v10H9l-5 4V5z',
  coins:
    'M5 6.5c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5S15.9 9 12 9 5 7.9 5 6.5zM5 6.5v11c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-11M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5',
  connection:
    'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7L11.5 7M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7L12.5 17',
  discount:
    'M4 4h7l9 9-7 7-9-9V4zM8.5 8.5a1.2 1.2 0 100-2.4 1.2 1.2 0 000 2.4z',
  failed: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 9l6 6M15 9l-6 6',
  files: 'M6 3h8l4 4v14H6zM14 3v4h4',
  guide: 'M12 3l9 5v8l-9 5-9-5V8l9-5zM12 12l9-4M12 12v9M12 12L3 8',
  info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8h.01',
  key: 'M8 12a3 3 0 100 6 3 3 0 000-6zM11 12h9M17 12v3M20 12v2',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  lock: 'M5 10h14v10H5zM8 10V7a4 4 0 018 0v3',
  menu: 'M4 6h16M4 12h16M4 18h16',
  monitor: 'M3 4h18v13H3zM8 21h8M12 17v4',
  odometer:
    'M12 3a9 9 0 100 18 9 9 0 000-18zM12 12l4-3M12 3v2M12 19v2M3 12h2M19 12h2',
  picture:
    'M3 5h18v14H3zM3 16l5-4 4 3 3-2 6 5M8.5 9.5a1 1 0 100-2 1 1 0 000 2z',
  question:
    'M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 114 2c-1 .8-1.5 1.2-1.5 2.5M12 17h.01',
  setup:
    'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1',
  success: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 12l3 3 5-6',
  tickets: 'M4 8h16v3a2 2 0 000 4v3H4v-3a2 2 0 000-4V8zM12 8v10',
  timer: 'M12 5a8 8 0 100 16 8 8 0 000-16zM12 9v4l3 2M9 2h6',
  unknown: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8h.01',
  user: 'M12 4.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM5 20c0-3.6 3.1-6 7-6s7 2.4 7 6',
  warning: 'M12 4l9 16H3l9-16zM12 10v4M12 17h.01',
};

const path = computed(() => ICON_PATHS[props.name] ?? ICON_PATHS.unknown ?? '');
</script>

<template>
  <svg
    aria-hidden="true"
    fill="none"
    :height="size"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    stroke-width="1.8"
    viewBox="0 0 24 24"
    :width="size"
  >
    <path :d="path" />
  </svg>
</template>
