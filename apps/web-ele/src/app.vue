<script lang="ts" setup>
import { useElementPlusDesignTokens } from '@kubuddy/hooks';

import { ElConfigProvider } from '#/adapter/element-plus';
import { elementLocale } from '#/locales';

defineOptions({ name: 'App' });

useElementPlusDesignTokens();
</script>

<template>
  <ElConfigProvider :locale="elementLocale">
    <RouterView />
  </ElConfigProvider>
</template>
