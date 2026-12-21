<script setup lang="ts">
import { BasicLayout } from '@kubuddy/layouts';

import KubuddyFooter from '#/components/KubuddyFooter.vue';
import { useAuthStore } from '#/store';

import KubuddyHeader from './KubuddyHeader.vue';

/**
 * 应用基础布局。
 *
 * 顶栏由 KubuddyHeader 完全接管（对齐原版 Kuboard 顶栏 DOM/交互）；
 * 其余壳层（侧栏、主内容滚动、页脚、响应式断点）沿用 @kubuddy/layouts。
 */
const authStore = useAuthStore();

async function handleLogout() {
  await authStore.logout(true);
}
</script>

<template>
  <BasicLayout @clear-preferences-and-logout="handleLogout">
    <template #header>
      <KubuddyHeader />
    </template>
    <template #footer>
      <KubuddyFooter />
    </template>
  </BasicLayout>
</template>

<style>
/*
   * 表格页的高度口径（全局，单点）：
   *
   * vxe-table 的 `height:'auto'` 需要父容器有**确定高度**才会把表体撑开；
   * 页面容器（.page）默认是 auto 高度 ⇒ 表体塌缩成全局 minHeight=180
   * ⇒ DOM 里有 20 行、屏幕上只看得见 2 行（假绿：行数对、实际不可用）。
   *
   * 这里给含表格的 .page 容器一个确定高度，并让表格容器在 flex 列里占满剩余空间。
   * 已在真实页面注入候选 CSS 实测：表体 66px → 673px，可见行 2 → 17
   * （与本来就正常的资源页一致）；无表格的页面不受影响。
   */
.page:has(.kb-grid-fill) {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.page .kb-grid-fill {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}

/*
 * 侧栏品牌块：数字取活体原版 .el-aside .logo 的口径（v4.3.7.1 的
 * index-DO-VzkJF.css 实测值）：
 *   .logo      { height: var(--kb-layout-header-height)=56px; padding: 0 16px }
 *   .logo-img  { width:28px; height:28px; margin-right:8px; object-fit:contain }
 *   .logo-text { font-size:16px; font-weight:700; letter-spacing:.3px }
 *
 * vben 的 VbenLogo 缺省是 32px / px-3(12px) / font-semibold ⇒ 这里收敛到原版数字。
 * 选择器锚在「aside 里带 KuBuddy 图标的链接」上，不动 @kubuddy/layouts 公共包：
 * 打开侧栏品牌（preferences.logo.enable）后，这一块才第一次有渲染宿主。
 */
aside a:has(img[alt='KuBuddy']) {
  flex: 1 1 auto;
  gap: 8px;
  justify-content: center;
  width: 100%;
  height: 56px;
  padding-inline: 16px;
}

aside a:has(img[alt='KuBuddy']) > div:first-child {
  width: 28px !important;
  height: 28px !important;
}

aside a:has(img[alt='KuBuddy']) img {
  width: 28px !important;
  height: 28px !important;
  object-fit: contain;
}

/* 折叠态侧栏 Logo：原版 .logo-img 恒带 margin-right 8px（即使文字已隐藏），
 * 居中后图标停在 x=14.5（复刻少了这个 margin 会右移到 18.5）。 */
aside a:has(img[alt='KuBuddy']):not(:has(> span)) img {
  margin-right: 8px;
}

aside a:has(img[alt='KuBuddy']) > span {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.3px;
}
</style>
