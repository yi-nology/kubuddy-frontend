<script lang="ts" setup>
/**
 * KuBuddy 登录页外壳（**自绘**，不再用 vben 的 AuthPageLayout）。
 *
 * 为什么不用 vben 的：
 *   vben 的 AuthPageLayout 左侧渲染 slogan 插画 —— **108KB 内联 SVG**
 *   （packages/effects/layouts/src/authentication/icons/slogan.vue），
 *   配文「开箱即用的大型中后台管理系统 / 工程化、高性能、跨组件库的前端模版」
 *   —— 这是 **vben 模板广告语**，原版 Java 登录页根本没有。
 *   ⇒ 既是保真问题（模板痕迹露在门面上），也是体积问题（白进首屏）。
 *
 * 原版形态（19080 实测截图 + DOM）：
 *   全屏深蓝动态背景 + 居中白色卡片 + 右上角版本号/主题/语言。
 */
import { LanguageToggle, ThemeToggle } from '@kubuddy/layouts';

import bgUrl from '#/assets/kubuddy-login-bg.svg';
import { sitePath } from '#/constants/site';

/** 产品版本号（构建期注入，来自 git describe / package.json）。 */
const appVersion = import.meta.env.VITE_APP_VERSION ?? 'v0.1.0';

/** 版本发布记录页（本站）。 */
const changelogUrl = sitePath('changelog/');
</script>

<template>
  <div class="kb-auth">
    <!-- 原版登录页背景（深蓝动态渐变 + K8s 元素漂移），取自原版静态资源 -->
    <img :src="bgUrl" alt="" class="kb-auth__bg" />

    <div class="kb-auth__top">
      <a
        class="kb-auth__version"
        :href="changelogUrl"
        rel="noreferrer"
        target="_blank"
      >
        {{ appVersion }}
      </a>
      <div class="kb-auth__tools">
        <ThemeToggle />
        <LanguageToggle />
      </div>
    </div>

    <div class="kb-auth__center">
      <!-- 子路由（登录页）渲染在这里；与 vben 的 AuthenticationFormView 同构 -->
      <RouterView v-slot="{ Component, route }">
        <Transition appear mode="out-in" name="slide-right">
          <KeepAlive :include="['Login']">
            <component :is="Component" :key="route.fullPath" />
          </KeepAlive>
        </Transition>
      </RouterView>
    </div>
  </div>
</template>

<style scoped>
.kb-auth {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  overflow: hidden;
  background: #1b2a63;
}

.kb-auth__bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  user-select: none;
  object-fit: cover;
}

.kb-auth__top {
  position: relative;
  z-index: 1;
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: flex-end;
  padding: 18px 24px;
}

.kb-auth__version {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 14px;
  color: rgb(255 255 255 / 82%);
  text-decoration: none;
}

.kb-auth__version:hover {
  color: #fff;
}

.kb-auth__tools {
  display: flex;
  gap: 6px;
  align-items: center;
}

/* 深色背景上，切换器默认的深色图标看不见 ⇒ 强制浅色（原版同样是浅色图标） */
.kb-auth__tools :deep(button),
.kb-auth__tools :deep(a) {
  color: rgb(255 255 255 / 85%);
}

.kb-auth__tools :deep(button:hover) {
  color: #fff;
}

.kb-auth__center {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 0 16px 48px;
}
</style>
