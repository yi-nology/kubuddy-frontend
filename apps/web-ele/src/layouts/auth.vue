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
 * 原版形态（30895 实测 DOM + 计算样式，2026-12-18 第五轮）：
 *   `.login-container` 深蓝径向渐变（+ 背景 svg 图）
 *   ├─ `.login-toolbar`（右上：版本号 · 三态主题 radio · 语言钮）
 *   └─ `.login-architecture`（flex gap 80px padding 24px）
 *        ├─ `svg.arch-connectors`（1320×480 绝对居中连接线）
 *        ├─ `.arch-side--left`：User/UI · AI Agent/MCP · CI/CD/OpenAPI 三张卡
 *        ├─ `.login-card-wrap`：RouterView（登录卡片本体）
 *        └─ `.arch-side--right`：prod/staging/dev 三个集群卡
 *   两侧卡片与连接线在视口 < 1500px 时整块隐藏（原版 media query）。
 *
 * 原版样式逐项取自 30895 的 computed style / cssText（数值见各条注释），
 * 类名保持 kb-auth__*，因为 tools/kb_login_check.mjs 与其它脚本按它取元素。
 */
import { computed } from 'vue';

import { LanguageToggle } from '@kubuddy/layouts';

import bgUrl from '#/assets/kubuddy-login-bg.svg';
import { EpThemeDark, EpThemeLight, EpThemeSystem } from '#/components/epIcons';
import { sitePath } from '#/constants/site';
import { setDarkMode, useKubuddyTheme } from '#/theme/kubuddyTheme';

/** 产品版本号（构建期注入，来自 git describe / package.json）。 */
const appVersion = import.meta.env.VITE_APP_VERSION ?? 'v0.1.0';

/** 版本发布记录页（本站）。 */
const changelogUrl = sitePath('changelog/');

const { state } = useKubuddyTheme();
const themeMode = computed(() => state.mode);

function handleThemeMode(mode: unknown) {
  setDarkMode(mode as 'dark' | 'system' | 'white');
}
</script>

<template>
  <div class="kb-auth">
    <!-- 原版 .login-bg：绝对铺满的背景 svg（取自原版静态资源） -->
    <div class="kb-auth__bg" aria-hidden="true">
      <img :src="bgUrl" alt="" class="kb-auth__bg-img" />
    </div>

    <div class="kb-auth__toolbar">
      <div class="kb-auth__version">
        <a
          class="kb-auth__version-link"
          :href="changelogUrl"
          rel="noreferrer"
          target="_blank"
        >
          <span class="kb-auth__version-mono">{{ appVersion }}</span>
        </a>
      </div>
      <el-radio-group
        class="toolbar-dark"
        size="small"
        :model-value="themeMode"
        @change="handleThemeMode"
      >
        <el-radio-button value="system">
          <el-icon style="transform: rotate(90deg)">
            <EpThemeSystem />
          </el-icon>
          系统
        </el-radio-button>
        <el-radio-button value="white">
          <el-icon><EpThemeLight /></el-icon>
        </el-radio-button>
        <el-radio-button value="dark">
          <el-icon><EpThemeDark /></el-icon>
        </el-radio-button>
      </el-radio-group>
      <div class="kb-auth__language">
        <LanguageToggle />
      </div>
    </div>

    <div class="kb-auth__arch">
      <!-- 原版 svg.arch-connectors：左侧三卡 → 卡片、卡片 → 右侧三卡的虚线连接 -->
      <svg
        aria-hidden="true"
        class="arch-connectors"
        preserveAspectRatio="xMidYMid meet"
        viewBox="0 0 1320 480"
      >
        <g class="arch-connector-group--left">
          <g
            fill="none"
            stroke="rgb(255 255 255 / 55%)"
            stroke-linecap="round"
            stroke-width="2"
          >
            <path d="M320,78 C 350,78 380,160 398,200" stroke-dasharray="6 7" />
            <path
              d="M320,240 C 350,240 380,240 398,240"
              stroke-dasharray="6 7"
            />
            <path
              d="M320,402 C 350,402 380,300 398,280"
              stroke-dasharray="6 7"
            />
          </g>
          <g fill="rgb(255 255 255 / 70%)">
            <circle cx="320" cy="78" r="5" />
            <circle cx="320" cy="240" r="5" />
            <circle cx="320" cy="402" r="5" />
          </g>
          <g
            class="arch-connector-badge"
            font-family="ui-monospace, 'SF Mono', Menlo, monospace"
            font-size="10"
            font-weight="700"
          >
            <g transform="translate(339, 130)">
              <rect
                fill="rgb(255 255 255 / 10%)"
                height="18"
                rx="4"
                stroke="rgb(255 255 255 / 35%)"
                stroke-width="1"
                width="32"
                x="0"
                y="0"
              />
              <text
                fill="rgb(255 255 255 / 90%)"
                text-anchor="middle"
                x="16"
                y="13"
              >
                UI
              </text>
            </g>
            <g transform="translate(335, 222)">
              <rect
                fill="rgb(255 255 255 / 10%)"
                height="18"
                rx="4"
                stroke="rgb(255 255 255 / 35%)"
                stroke-width="1"
                width="40"
                x="0"
                y="0"
              />
              <text
                fill="rgb(255 255 255 / 90%)"
                text-anchor="middle"
                x="20"
                y="13"
              >
                MCP
              </text>
            </g>
            <g transform="translate(335, 332)">
              <rect
                fill="rgb(255 255 255 / 10%)"
                height="18"
                rx="4"
                stroke="rgb(255 255 255 / 35%)"
                stroke-width="1"
                width="52"
                x="0"
                y="0"
              />
              <text
                fill="rgb(255 255 255 / 90%)"
                text-anchor="middle"
                x="26"
                y="13"
              >
                OpenAPI
              </text>
            </g>
          </g>
        </g>
        <g class="arch-connector-group--right">
          <g
            fill="none"
            stroke="rgb(255 255 255 / 55%)"
            stroke-linecap="round"
            stroke-width="2"
          >
            <path
              d="M922,200 C 940,160 970,90 1000,76"
              stroke-dasharray="6 7"
            />
            <path
              d="M922,240 C 940,240 970,240 1000,240"
              stroke-dasharray="6 7"
            />
            <path
              d="M922,280 C 940,300 970,392 1000,404"
              stroke-dasharray="6 7"
            />
          </g>
          <g fill="rgb(255 255 255 / 70%)">
            <circle cx="922" cy="200" r="5" />
            <circle cx="922" cy="240" r="5" />
            <circle cx="922" cy="280" r="5" />
          </g>
        </g>
      </svg>

      <div aria-hidden="true" class="arch-side arch-side--left">
        <div class="arch-card" data-kind="user">
          <div class="arch-card-icon">
            <svg fill="currentColor" height="20" viewBox="0 0 24 24" width="20">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 22 Q4 14 12 14 Q20 14 20 22 Z" />
            </svg>
          </div>
          <div class="arch-card-text">
            <div class="arch-card-title">User</div>
            <div class="arch-card-sub">用户</div>
          </div>
          <div class="arch-card-badge">UI</div>
        </div>
        <div class="arch-card" data-kind="agent">
          <div class="arch-card-icon">
            <svg
              fill="none"
              height="20"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-width="1.8"
              viewBox="0 0 24 24"
              width="20"
            >
              <rect height="11" rx="3" width="14" x="5" y="7" />
              <line x1="12" x2="12" y1="2" y2="7" />
              <circle cx="12" cy="2" fill="currentColor" r="1.4" />
              <circle
                cx="9"
                cy="13"
                fill="currentColor"
                r="1.2"
                stroke="none"
              />
              <circle
                cx="15"
                cy="13"
                fill="currentColor"
                r="1.2"
                stroke="none"
              />
              <rect
                fill="currentColor"
                height="1.4"
                rx="0.7"
                stroke="none"
                width="4"
                x="10"
                y="15.5"
              />
            </svg>
          </div>
          <div class="arch-card-text">
            <div class="arch-card-title">AI Agent</div>
            <div class="arch-card-sub">AI 智能体</div>
          </div>
          <div class="arch-card-badge arch-card-badge--purple">MCP</div>
        </div>
        <div class="arch-card" data-kind="cicd">
          <div class="arch-card-icon">
            <svg
              fill="none"
              height="20"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="1.8"
              viewBox="0 0 24 24"
              width="20"
            >
              <path d="M7 4 L3 12 L7 20" />
              <path d="M17 4 L21 12 L17 20" />
            </svg>
          </div>
          <div class="arch-card-text">
            <div class="arch-card-title">CI / CD</div>
            <div class="arch-card-sub">持续集成</div>
          </div>
          <div class="arch-card-badge arch-card-badge--cyan">OpenAPI</div>
        </div>
      </div>

      <div class="kb-auth__wrap">
        <!-- 子路由（登录页）渲染在这里；与 vben 的 AuthenticationFormView 同构 -->
        <RouterView v-slot="{ Component, route }">
          <Transition appear mode="out-in" name="slide-right">
            <KeepAlive :include="['Login']">
              <component :is="Component" :key="route.fullPath" />
            </KeepAlive>
          </Transition>
        </RouterView>
      </div>

      <div aria-hidden="true" class="arch-side arch-side--right">
        <div class="arch-card arch-card--cluster" data-kind="prod">
          <div class="arch-card-icon arch-card-icon--cluster">
            <svg
              fill="none"
              height="22"
              stroke="currentColor"
              stroke-width="1.6"
              viewBox="0 0 24 24"
              width="22"
            >
              <circle cx="12" cy="12" r="9" />
              <line stroke-linecap="round" x1="12" x2="12" y1="3" y2="21" />
              <line stroke-linecap="round" x1="3" x2="21" y1="12" y2="12" />
              <line
                stroke-linecap="round"
                x1="5.5"
                x2="18.5"
                y1="5.5"
                y2="18.5"
              />
              <line
                stroke-linecap="round"
                x1="18.5"
                x2="5.5"
                y1="5.5"
                y2="18.5"
              />
            </svg>
          </div>
          <div class="arch-card-text">
            <div class="arch-card-title">prod-cluster</div>
            <div class="arch-card-sub">生产环境 · 12 节点</div>
          </div>
          <div class="arch-card-status arch-card-status--ok">
            <span class="dot"></span>在线
          </div>
        </div>
        <div class="arch-card arch-card--cluster" data-kind="staging">
          <div class="arch-card-icon arch-card-icon--cluster">
            <svg
              fill="none"
              height="22"
              stroke="currentColor"
              stroke-width="1.6"
              viewBox="0 0 24 24"
              width="22"
            >
              <circle cx="12" cy="12" r="9" />
              <line stroke-linecap="round" x1="12" x2="12" y1="3" y2="21" />
              <line stroke-linecap="round" x1="3" x2="21" y1="12" y2="12" />
              <line
                stroke-linecap="round"
                x1="5.5"
                x2="18.5"
                y1="5.5"
                y2="18.5"
              />
              <line
                stroke-linecap="round"
                x1="18.5"
                x2="5.5"
                y1="5.5"
                y2="18.5"
              />
            </svg>
          </div>
          <div class="arch-card-text">
            <div class="arch-card-title">staging-cluster</div>
            <div class="arch-card-sub">预发布 · 5 节点</div>
          </div>
          <div class="arch-card-status arch-card-status--ok">
            <span class="dot"></span>在线
          </div>
        </div>
        <div class="arch-card arch-card--cluster" data-kind="dev">
          <div class="arch-card-icon arch-card-icon--cluster">
            <svg
              fill="none"
              height="22"
              stroke="currentColor"
              stroke-width="1.6"
              viewBox="0 0 24 24"
              width="22"
            >
              <circle cx="12" cy="12" r="9" />
              <line stroke-linecap="round" x1="12" x2="12" y1="3" y2="21" />
              <line stroke-linecap="round" x1="3" x2="21" y1="12" y2="12" />
              <line
                stroke-linecap="round"
                x1="5.5"
                x2="18.5"
                y1="5.5"
                y2="18.5"
              />
              <line
                stroke-linecap="round"
                x1="18.5"
                x2="5.5"
                y1="5.5"
                y2="18.5"
              />
            </svg>
          </div>
          <div class="arch-card-text">
            <div class="arch-card-title">dev-cluster</div>
            <div class="arch-card-sub">开发测试 · 3 节点</div>
          </div>
          <div class="arch-card-status arch-card-status--warn">
            <span class="dot"></span>同步中
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 原版 .login-container（cssText 逐字，含 @supports color-mix 分支） ── */
.kb-auth {
  --login-accent: #8fb4fb;
  --login-brand-soft: #8fa6c9;

  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100vh;
  min-height: 600px;
  overflow: hidden;
  background:
    radial-gradient(
      60% 50% at 20% 25%,
      rgb(57 90 143 / 55%) 0%,
      transparent 60%
    ),
    radial-gradient(
      70% 55% at 85% 75%,
      rgb(59 130 246 / 26%) 0%,
      transparent 60%
    ),
    radial-gradient(
      50% 40% at 50% 95%,
      rgb(56 178 160 / 14%) 0%,
      transparent 65%
    ),
    linear-gradient(135deg, rgb(7 11 20), rgb(14 22 38) 45%, rgb(26 39 64));
  isolation: isolate;
}

@supports (color: color-mix(in srgb, red, blue)) {
  .kb-auth {
    --login-accent: color-mix(
      in srgb,
      var(--kb-color-accent) 72%,
      var(--el-color-white)
    );
    --login-brand-soft: color-mix(
      in srgb,
      var(--kb-brand-color) 45%,
      var(--el-color-white)
    );

    background:
      radial-gradient(
        ellipse 60% 50% at 20% 25%,
        color-mix(in srgb, var(--kb-brand-color) 60%, transparent) 0%,
        transparent 60%
      ),
      radial-gradient(
        ellipse 70% 55% at 85% 75%,
        color-mix(in srgb, var(--kb-color-accent) 30%, transparent) 0%,
        transparent 60%
      ),
      radial-gradient(
        ellipse 50% 40% at 50% 95%,
        color-mix(in srgb, var(--el-color-success) 14%, transparent) 0%,
        transparent 65%
      ),
      linear-gradient(
        135deg,
        color-mix(in srgb, var(--kb-brand-color) 10%, #05070d),
        color-mix(in srgb, var(--kb-brand-color) 40%, #070b16) 55%,
        color-mix(in srgb, var(--kb-brand-color) 62%, #0b1220)
      );
  }
}

/* ── 原版 .login-bg（z0 铺满，不接事件） ── */
.kb-auth__bg {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  user-select: none;
}

.kb-auth__bg-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center center;
}

/* ── 原版 .login-toolbar（右上角：版本号 / 三态主题 / 语言） ── */
.kb-auth__toolbar {
  position: absolute;
  top: 20px;
  right: 24px;
  z-index: 20;
  display: flex;
  gap: 14px;
  align-items: center;
  color: rgb(255 255 255 / 88%);
}

.kb-auth__version-link {
  font-size: var(--kb-font-size-xs);
  color: rgb(255 255 255 / 70%);
  text-decoration: none;
}

.kb-auth__version-mono {
  font-family: var(--kb-font-family-mono);
}

.kb-auth__version-link:hover {
  color: rgb(255 255 255 / 95%);
}

/* 三态主题：原版把 el-radio-button 的底色/边框全部压成半透明浅色 */
.kb-auth__toolbar :deep(.toolbar-dark) {
  padding: 2px;
  background: rgb(255 255 255 / 8%);
  border: 1px solid rgb(255 255 255 / 22%);
  border-radius: var(--kb-radius-sm);
}

.kb-auth__toolbar :deep(.toolbar-dark .el-radio-button) {
  margin: 0 !important;
}

.kb-auth__toolbar :deep(.toolbar-dark .el-radio-button__inner) {
  color: rgb(255 255 255 / 85%) !important;
  background: none !important;
  border-color: rgb(255 255 255 / 25%) !important;
}

.kb-auth__toolbar
  :deep(.toolbar-dark .el-radio-button:first-child .el-radio-button__inner) {
  border-left-color: transparent !important;
}

.kb-auth__toolbar
  :deep(.toolbar-dark .el-radio-button:last-child .el-radio-button__inner) {
  border-right-color: transparent !important;
}

.kb-auth__toolbar
  :deep(
    .toolbar-dark
      .el-radio-button__original-radio:checked
      + .el-radio-button__inner
  ) {
  color: var(--kb-brand-color) !important;
  background: var(--el-color-white) !important;
  border-color: rgb(255 255 255 / 35%) !important;
  box-shadow: none !important;
}

/* 语言钮：深色背景上强制浅色（原版 .toolBar-icon 也是浅色） */
.kb-auth__language :deep(button) {
  color: rgb(255 255 255 / 85%);
}

.kb-auth__language :deep(button:hover) {
  color: #fff;
  background-color: rgb(255 255 255 / 12%);
}

/* ── 原版 .login-architecture ── */
.kb-auth__arch {
  position: relative;
  z-index: 10;
  display: flex;
  gap: 80px;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: 24px;
}

.arch-connectors {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 5;
  width: 1320px;
  height: 480px;
  overflow: visible;
  pointer-events: none;
  transform: translate(-50%, -50%);
}

.arch-side {
  display: flex;
  flex: 0 0 360px;
  flex-direction: column;
  gap: 60px;
  pointer-events: none;
}

.arch-card {
  position: relative;
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 28px 22px;
  pointer-events: auto;
  background: rgb(255 255 255 / 7%);
  border: 1px solid rgb(255 255 255 / 16%);
  border-radius: var(--kb-radius-xl);
  box-shadow: 0 8px 32px rgb(7 12 36 / 28%);
  backdrop-filter: blur(14px);
  transition:
    transform 0.4s,
    background-color 0.3s,
    border-color 0.3s;
}

.arch-card::before {
  position: absolute;
  inset: -1px;
  z-index: -1;
  content: '';
  background: inherit;
  border-radius: inherit;
  opacity: 0.45;
  filter: blur(12px);
}

.arch-card:hover {
  background: rgb(255 255 255 / 12%);
  border-color: rgb(255 255 255 / 28%);
  transform: translateY(-2px);
}

.arch-card[data-kind='user'] .arch-card-icon {
  color: var(--login-accent);
}

.arch-card[data-kind='agent'] .arch-card-icon {
  color: var(--login-brand-soft);
}

.arch-card[data-kind='cicd'] .arch-card-icon {
  color: var(--el-color-success);
}

.arch-card-icon {
  display: flex;
  flex: 0 0 44px;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  background: rgb(255 255 255 / 8%);
  border-radius: var(--kb-radius-lg);
}

.arch-card-icon svg {
  width: 24px;
  height: 24px;
}

.arch-card-text {
  flex: 1 1 0%;
  min-width: 0;
}

.arch-card-title {
  font-size: var(--kb-font-size-lg);
  font-weight: 700;
  color: rgb(255 255 255 / 95%);
  letter-spacing: 0.3px;
  white-space: nowrap;
}

.arch-card-sub {
  margin-top: 4px;
  font-size: var(--kb-font-size-xs);
  color: rgb(255 255 255 / 60%);
}

.arch-card-badge {
  padding: 4px 10px;
  font-family: var(--kb-font-family-mono);
  font-size: var(--kb-font-size-2xs);
  font-weight: var(--kb-font-weight-bold);
  color: var(--login-accent);
  background: rgb(59 130 246 / 14%);
  border: 1px solid rgb(59 130 246 / 40%);
  border-radius: var(--kb-radius-sm);
}

.arch-card-badge--purple {
  color: var(--login-brand-soft);
  background: color-mix(in srgb, var(--kb-color-emphasis) 14%, transparent);
  border-color: color-mix(in srgb, var(--kb-color-emphasis) 40%, transparent);
}

.arch-card-badge--cyan {
  color: var(--el-color-success);
  background: color-mix(in srgb, var(--el-color-success) 14%, transparent);
  border-color: color-mix(in srgb, var(--el-color-success) 40%, transparent);
}

.arch-card--cluster {
  padding: 26px 22px;
}

.arch-card-icon--cluster {
  flex: 0 0 50px;
  width: 50px;
  height: 50px;
  color: rgb(255 255 255 / 92%);
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--kb-color-accent) 34%, transparent),
    color-mix(in srgb, var(--kb-brand-color) 40%, transparent)
  );
  border-radius: var(--kb-radius-xl);
}

.arch-card-icon--cluster svg {
  width: 26px;
  height: 26px;
}

.arch-card-status {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: var(--kb-font-size-xs);
  font-weight: 700;
}

.arch-card-status .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: 0 0 10px currentcolor;
}

.arch-card-status--ok {
  color: var(--el-color-success);
}

.arch-card-status--ok .dot {
  background: var(--el-color-success);
}

.arch-card-status--warn {
  color: var(--el-color-warning);
}

.arch-card-status--warn .dot {
  background: var(--el-color-warning);
}

/* 原版 .login-card-wrap（z10，width: min(520px, 100%)） */
.kb-auth__wrap {
  position: relative;
  z-index: 10;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: min(520px, 100%);
}

/* 原版 media query：视口 < 1500px 隐藏两侧卡片与连接线 */
@media (max-width: 1500px) {
  .arch-side--left,
  .arch-side--right,
  .arch-connectors .arch-connector-group--left,
  .arch-connectors .arch-connector-group--right {
    display: none;
  }
}

/* 原版 @media (max-width: 600px)：工具条贴边收紧 */
@media (max-width: 600px) {
  .kb-auth__toolbar {
    top: 12px;
    right: 12px;
    gap: 8px;
  }
}
</style>
