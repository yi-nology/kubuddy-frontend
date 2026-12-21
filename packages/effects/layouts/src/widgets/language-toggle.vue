<script setup lang="ts">
import type { SupportedLanguagesType } from '@kubuddy/locales';

import { computed } from 'vue';

import { SUPPORT_LANGUAGES } from '@kubuddy/constants';
import { loadLocaleMessages } from '@kubuddy/locales';
import { preferences, updatePreferences } from '@kubuddy/preferences';

/**
 * 语言切换钮 —— 对齐原版 `Language` 组件。
 *
 * 取证基准（原版前端产物 `Version-DGhxC9JW.js` 逐字）：
 *   · 按钮 = `KbHeaderIconButton`：默认插槽**只渲染 `el-icon`**（无文字节点）
 *     ⇒ **纯图标钮**；图标 = `ElIconSwitch`（下面 svg 路径逐字取自原版）；
 *   · 外层 `el-tooltip`（content=`语言` / `Language`，placement=bottom，show-after=400）；
 *   · 内层 `el-dropdown` trigger=click，项 = 简体中文 / English，
 *     **当前语言项 `disabled`**（置灰，不可选）；
 *   · 切换后：`locale=l` + `setGlobalState("language",l)` + **`location.reload()`**。
 *
 * 与原版的区别（已定义）：原版的语言值为 `zh`/`en`，
 * 本仓使用 vben 的 `zh-CN`/`en-US`（内部取值域不同，**用户可见文案一致**）。
 * 原版的语言钮在登录页右上工具条与应用顶栏里各用一次 ——
 * 本组件被两处共用（`layouts/auth.vue` 登录页工具条 + `basic/header` 顶栏）。
 */
defineOptions({
  name: 'LanguageToggle',
});

/** 当前语言（vben 偏好）。 */
const current = computed(
  () => preferences.app.locale as SupportedLanguagesType,
);

/** 无偏好的提示文案（原版 i18n：zh=语言 / en=Language）。 */
const label = computed(() => (current.value === 'en-US' ? 'Language' : '语言'));

async function handleCommand(value: unknown) {
  const locale = value as SupportedLanguagesType;
  if (!locale || locale === current.value) return;
  updatePreferences({ app: { locale } });
  try {
    localStorage.setItem(
      'kuboard-global.language',
      locale === 'en-US' ? 'en' : 'zh',
    );
  } catch {
    /* 隐私模式等存储不可用时忽略 */
  }
  await loadLocaleMessages(locale);
  // 原版：locale=l; setGlobalState("language",l); location.reload()
  window.location.reload();
}
</script>

<template>
  <el-tooltip :content="label" placement="bottom" :show-after="400">
    <el-dropdown trigger="click" @command="handleCommand">
      <button :aria-label="label" class="header-icon-btn" type="button">
        <svg
          aria-hidden="true"
          fill="currentColor"
          height="18"
          viewBox="0 0 1024 1024"
          width="18"
        >
          <path
            d="M118.656 438.656a32 32 0 0 1 0-45.248L416 96l4.48-3.776A32 32 0 0 1 461.248 96l3.712 4.48a32.064 32.064 0 0 1-3.712 40.832L218.56 384H928a32 32 0 1 1 0 64H141.248a32 32 0 0 1-22.592-9.344M64 608a32 32 0 0 1 32-32h786.752a32 32 0 0 1 22.656 54.592L608 928l-4.48 3.776a32.064 32.064 0 0 1-40.832-49.024L805.632 640H96a32 32 0 0 1-32-32"
          />
        </svg>
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item
            v-for="opt in SUPPORT_LANGUAGES"
            :key="opt.value"
            :command="opt.value"
            :disabled="current === opt.value"
          >
            {{ opt.label }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </el-tooltip>
</template>

<style scoped>
/* 原版 css/Version-CWcZFBUq.css 的 .header-icon-btn 逐字（尺寸/颜色/圆角/悬停效果）。 */
.header-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  margin: 0;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background-color: transparent;
  border: none;
  border-radius: 8px;
  transition: all 0.15s ease;
}

.header-icon-btn:hover:not(:disabled) {
  color: var(--kb-current-primary-text, var(--kb-color-primary-text));
  background-color: var(--kb-color-bg-hover);
}

.header-icon-btn:active:not(:disabled) {
  transform: scale(0.96);
}
</style>
