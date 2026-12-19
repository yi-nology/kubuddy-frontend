<script lang="ts" setup>
import { onMounted } from 'vue';

import { useElementPlusDesignTokens } from '@kubuddy/hooks';

import { ElConfigProvider } from '#/adapter/element-plus';
import { useNewVersionNotice } from '#/composables/useNewVersionNotice';
import { useOidcSilentRefresh } from '#/composables/useOidcSilentRefresh';
import { elementLocale } from '#/locales';
import { useBrandingStore } from '#/store';
import { useKubuddyTheme } from '#/theme/kubuddyTheme';

defineOptions({ name: 'App' });

useElementPlusDesignTokens();

/**
 * 主题设置（调色板 / 自定义主色 / 暗色模式 / 界面开关）。
 * 必须在 useElementPlusDesignTokens 之后初始化：我们的 post watcher
 * 要覆盖回原版完整 5 色 × 12 组 --el-color-* 变量。
 */
const { state: kubuddyThemeState } = useKubuddyTheme();

/**
 * OIDC 静默续期：App 根组件启动轮询。
 *
 * 上游同款（bundle 的 App setup）：`const l = GLe(); onMounted(() => { l.start(); })`
 * ⇒ 只有「OIDC 登录来的」令牌且临近过期时才会真的发请求。
 */
const { start: startOidcSilentRefresh } = useOidcSilentRefresh();

/**
 * 品牌配置（侧栏 logo/名称、favicon、document.title）。
 *
 * 上游同款（bundle App setup，index-8E-ewyVQ.js @2021932）：
 * `onMounted(() => { loadBranding() })` ⇒ 匿名接口 + 落地到主题/标题。
 * 取数幂等（登录页也会触发一次），失败静默。
 */
const brandingStore = useBrandingStore();

/**
 * 「检测到新版本」提示（对齐原版 App setup 的版本检测：启动时查一次最新版本，
 * 比当前版本新就弹「检测到新版本」，可「忽略此版本」）。
 */
const { checkLatestVersion } = useNewVersionNotice();

onMounted(() => {
  startOidcSilentRefresh();
  void brandingStore.loadBranding();
  void checkLatestVersion();
});
</script>

<template>
  <ElConfigProvider
    :locale="elementLocale"
    :size="kubuddyThemeState.assemblySize"
  >
    <RouterView />
  </ElConfigProvider>
</template>
