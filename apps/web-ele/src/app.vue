<script lang="ts" setup>
import { onMounted } from 'vue';

import { useElementPlusDesignTokens } from '@kubuddy/hooks';

import { ElConfigProvider } from '#/adapter/element-plus';
import { useOidcSilentRefresh } from '#/composables/useOidcSilentRefresh';
import { elementLocale } from '#/locales';

defineOptions({ name: 'App' });

useElementPlusDesignTokens();

/**
 * OIDC 静默续期：App 根组件启动轮询。
 *
 * 上游同款（bundle 的 App setup）：`const l = GLe(); onMounted(() => { l.start(); })`
 * ⇒ 只有「OIDC 登录来的」令牌且临近过期时才会真的发请求。
 */
const { start: startOidcSilentRefresh } = useOidcSilentRefresh();

onMounted(() => {
  startOidcSilentRefresh();
});
</script>

<template>
  <ElConfigProvider :locale="elementLocale">
    <RouterView />
  </ElConfigProvider>
</template>
