<script setup lang="ts">
import { computed } from 'vue';

import { useBrandingStore } from '#/store';

defineOptions({
  name: 'KubuddyFooter',
});

const brandingStore = useBrandingStore();

/**
 * 页脚文案：对齐原版 footer（默认 https://kuboard.cn，可由品牌配置 foot 覆盖）。
 */
const footerText = computed(() => brandingStore.foot || 'https://kuboard.cn');
</script>

<template>
  <div class="footer flx-center">{{ footerText }}</div>
</template>

<style>
.footer.flx-center {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  font-size: 14px;
  color: #6b7280;
  background-color: var(--el-bg-color);
}

html.dark .footer.flx-center {
  color: #9ca3af;
}

footer:has(> .footer.flx-center) {
  background: transparent;
}
</style>
