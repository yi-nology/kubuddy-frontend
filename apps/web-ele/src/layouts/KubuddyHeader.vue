<script setup lang="ts">
/**
 * 顶栏（对齐原版 Kuboard v4.3.7.3 实测 DOM / 样式）。
 *
 * 原版结构（30895 中文界面实测）：
 *   header > .tool-bar-lf（#collapseIcon + #breadcrumb + 详情上下文 .kb-detail-context）
 *          + .tool-bar-ri（.header-icon [版本号 · 全局搜索 · 控件尺寸 · 语言 · 主题 ·
 *              消息通知 · 全屏] + span.username + 头像 el-dropdown）
 *
 * 头像菜单 6 项：个人信息 / 修改密码 / 所属分组 / 权限信息 / 访问密钥 / 退出登录；
 * 退出先弹确认框（标题「温馨提示」/正文「您是否确认退出登录？」）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { Breadcrumb, LanguageToggle } from '@kubuddy/layouts';
import { preferences, usePreferences } from '@kubuddy/preferences';
import { useUserStore } from '@kubuddy/stores';

import { ElMessageBox } from '#/adapter/element-plus';
import {
  EpCheck,
  EpEdit,
  EpFullscreen,
  EpLock,
  EpLogout,
  EpMenuCollapse,
  EpMenuExpand,
  EpSearch,
  EpSetting,
  EpUserFilled,
  EpUserOutline,
} from '#/components/epIcons';
import KubuddyDensityControl from '#/components/KubuddyDensityControl.vue';
import KubuddyDetailTabs from '#/components/KubuddyDetailTabs.vue';
import KubuddyGlobalSearch from '#/components/KubuddyGlobalSearch.vue';
import KubuddyNotice from '#/components/KubuddyNotice.vue';
import KubuddyThemeSettings from '#/components/KubuddyThemeSettings.vue';
import { sitePath } from '#/constants/site';
import { useAuthStore } from '#/store';
import { setMenuCollapsed, useKubuddyTheme } from '#/theme/kubuddyTheme';
import { detailTabsState } from '#/views/k8s/resource/detailTabs';

defineOptions({ name: 'KubuddyHeader' });

const router = useRouter();
const userStore = useUserStore();
const authStore = useAuthStore();
const { sidebarCollapsed } = usePreferences();
const { currentPrimary } = useKubuddyTheme();

/** 产品版本号（构建期注入，与登录页右上角同一来源）。 */
const appVersion = import.meta.env.VITE_APP_VERSION ?? 'v0.1.0';
/** 版本发布记录页（本站；原版外链 kuboard.cn 的既定品牌差异）。 */
const changelogUrl = sitePath('changelog/');

const searchRef = ref<null | { open: () => void }>(null);
const searchBtnRef = ref<HTMLElement | null>(null);
const isFullscreen = ref(false);

/* 全局搜索首次登录引导浮层（原版：kb-gs-guide-popper / localStorage kb-global-search-guide-done） */
const GUIDE_DONE_KEY = 'kb-global-search-guide-done';
const guideVisible = ref(false);
let guideChecked = false;

function readGuideDoneKeys(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(GUIDE_DONE_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

/** 当前登录来源（dao / oidc / webhook）——原版键形如「dao:admin」。 */
function currentLoginSource(): string {
  try {
    const raw = localStorage.getItem('kuboard-last-login-userSource');
    if (!raw) return 'dao';
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'string' && parsed) return parsed;
    } catch {
      /* 非 JSON 时按原始串处理 */
    }
    return raw.replaceAll('"', '') || 'dao';
  } catch {
    return 'dao';
  }
}

function currentGuideUserKey(): string {
  const username = userStore.userInfo?.username || '';
  return username ? `${currentLoginSource()}:${username}` : '';
}

function markGuideDone() {
  const key = currentGuideUserKey();
  if (!key) return;
  const keys = readGuideDoneKeys();
  if (keys.includes(key)) return;
  keys.push(key);
  try {
    localStorage.setItem(GUIDE_DONE_KEY, JSON.stringify(keys));
  } catch {
    /* 存储不可用时忽略 */
  }
}

function maybeShowGuide() {
  if (guideChecked) return;
  if (!userStore.userInfo?.username) return;
  guideChecked = true;
  const key = currentGuideUserKey();
  if (key && !readGuideDoneKeys().includes(key)) {
    guideVisible.value = true;
  }
}

watch(() => userStore.userInfo?.username, maybeShowGuide, { immediate: true });

function dismissGuide(mark = true) {
  if (guideVisible.value) guideVisible.value = false;
  if (mark) markGuideDone();
}

const collapseLabel = computed(() =>
  sidebarCollapsed.value ? '展开菜单' : '收起菜单',
);

const displayName = computed(() => {
  return userStore.userInfo?.realName || userStore.userInfo?.username || '';
});

const avatarText = computed(() => {
  const name = displayName.value || userStore.userInfo?.username || '';
  return name.slice(0, 1).toUpperCase();
});

type UserMenuKey =
  | 'authorities'
  | 'groups'
  | 'keySecrets'
  | 'logout'
  | 'password'
  | 'profile';

const userMenus: Array<{
  icon: typeof EpUserOutline;
  key: UserMenuKey;
  label: string;
}> = [
  { icon: EpUserOutline, key: 'profile', label: '个人信息' },
  { icon: EpEdit, key: 'password', label: '修改密码' },
  { icon: EpUserFilled, key: 'groups', label: '所属分组' },
  { icon: EpSetting, key: 'authorities', label: '权限信息' },
  { icon: EpLock, key: 'keySecrets', label: '访问密钥' },
  { icon: EpLogout, key: 'logout', label: '退出登录' },
];

function toggleSidebar() {
  setMenuCollapsed(!sidebarCollapsed.value);
}

function openSearch() {
  searchRef.value?.open();
}

function handleSearchClick() {
  // 原版：引导显示时点搜索按钮 ⇒ 收起引导、记 done、打开搜索弹窗
  if (guideVisible.value) dismissGuide();
  openSearch();
}

function onGuideTry() {
  dismissGuide();
  openSearch();
}

function onGuideDismiss() {
  dismissGuide();
}

function onGuideShortcutKeydown(e: KeyboardEvent) {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 'k' &&
    guideVisible.value
  ) {
    dismissGuide();
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => undefined);
  } else {
    document.documentElement.requestFullscreen().catch(() => undefined);
  }
}

function syncFullscreen() {
  isFullscreen.value = Boolean(document.fullscreenElement);
}

async function handleLogout() {
  try {
    await ElMessageBox.confirm('您是否确认退出登录？', '温馨提示', {
      cancelButtonText: '取消',
      confirmButtonText: '确定',
      type: 'warning',
    });
  } catch {
    return;
  }
  await authStore.logout(true);
}

function handleUserCommand(key: UserMenuKey) {
  if (key === 'logout') {
    void handleLogout();
    return;
  }
  void router.push({ path: '/profile', query: { tab: key } });
}

// 让未使用告警消掉：preferences 在模板里读 breadcrumb 配置
const breadcrumbEnabled = computed(() => preferences.breadcrumb.enable);

/** 详情页面包屑（原版顶栏里是「<Kind> / <Kind> Details」，正文没有）。 */
const detailBreadcrumb = computed(() => {
  if (!detailTabsState.visible || !detailTabsState.resourceLabel) return null;
  return {
    label: detailTabsState.resourceLabel,
    listPath: detailTabsState.listPath,
  };
});

onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreen);
  document.addEventListener('keydown', onGuideShortcutKeydown, {
    capture: true,
  });
});

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', syncFullscreen);
  document.removeEventListener('keydown', onGuideShortcutKeydown, true);
});
</script>

<template>
  <div class="tool-bar-lf" :style="{ '--el-color-primary': currentPrimary }">
    <el-tooltip :content="collapseLabel" placement="bottom" :show-after="400">
      <button
        :aria-label="collapseLabel"
        class="header-icon-btn header-icon-btn--default collapse-icon kb-header-collapse"
        id="collapseIcon"
        type="button"
        @click="toggleSidebar"
      >
        <i class="el-icon">
          <EpMenuExpand v-if="sidebarCollapsed" />
          <EpMenuCollapse v-else />
        </i>
      </button>
    </el-tooltip>

    <div v-if="breadcrumbEnabled" class="kb-breadcrumb-box">
      <el-breadcrumb
        v-if="detailBreadcrumb"
        class="kb-detail-breadcrumb"
        separator="/"
      >
        <el-breadcrumb-item
          :to="
            detailBreadcrumb.listPath
              ? { path: detailBreadcrumb.listPath }
              : undefined
          "
        >
          {{ detailBreadcrumb.label }}
        </el-breadcrumb-item>
        <el-breadcrumb-item>
          {{ detailBreadcrumb.label }}详情
        </el-breadcrumb-item>
      </el-breadcrumb>
      <Breadcrumb
        v-else
        :hide-when-only-one="preferences.breadcrumb.hideOnlyOne"
        :only-current="true"
        :show-home="preferences.breadcrumb.showHome"
        :show-icon="preferences.breadcrumb.showIcon"
        :type="preferences.breadcrumb.styleType"
      />
    </div>

    <KubuddyDetailTabs />
  </div>

  <div class="tool-bar-ri" :style="{ '--el-color-primary': currentPrimary }">
    <div class="header-icon">
      <div class="header-tool--optional">
        <el-link
          class="kuboard-version"
          :href="changelogUrl"
          rel="noreferrer"
          target="_blank"
        >
          <span class="text-mono">{{ appVersion }}</span>
        </el-link>
      </div>

      <el-tooltip
        content="全局搜索 (Ctrl K)"
        placement="bottom"
        :show-after="400"
      >
        <button
          ref="searchBtnRef"
          aria-label="全局搜索 (Ctrl K)"
          class="header-icon-btn header-icon-btn--accent header-icon-btn--lg global-search-trigger"
          data-testid="kb-global-search-trigger"
          type="button"
          @click="handleSearchClick"
        >
          <svg
            aria-hidden="true"
            class="global-search-trigger__glyph"
            viewBox="0 0 1024 1024"
          >
            <path
              fill="currentColor"
              d="m795.904 750.72 124.992 124.928a32 32 0 0 1-45.248 45.248L750.656 795.904a416 416 0 1 1 45.248-45.248zM480 832a352 352 0 1 0 0-704 352 352 0 0 0 0 704"
            />
          </svg>
        </button>
      </el-tooltip>

      <KubuddyDensityControl />

      <div id="language" class="header-dropdown">
        <LanguageToggle />
      </div>

      <KubuddyThemeSettings />

      <KubuddyNotice />

      <div id="fullscreen" class="fullscreen header-tool--optional">
        <el-tooltip content="全屏" placement="bottom" :show-after="400">
          <button
            aria-label="全屏"
            :aria-pressed="isFullscreen"
            class="header-icon-btn header-icon-btn--default"
            type="button"
            @click="toggleFullscreen"
          >
            <i class="el-icon"><EpFullscreen /></i>
          </button>
        </el-tooltip>
      </div>
    </div>

    <span class="username">{{ displayName }}</span>

    <el-dropdown trigger="click" @command="handleUserCommand">
      <div aria-haspopup="menu" class="avatar" role="button" tabindex="0">
        <div aria-hidden="true" class="vue-avatar--wrapper">
          <span>{{ avatarText }}</span>
        </div>
      </div>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item
            v-for="item in userMenus"
            :key="item.key"
            :command="item.key"
          >
            <i class="el-icon">
              <component :is="item.icon" />
            </i>
            {{ item.label }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>

  <KubuddyGlobalSearch ref="searchRef" />

  <el-popover
    :visible="guideVisible"
    :virtual-ref="searchBtnRef ?? undefined"
    :width="300"
    placement="bottom-end"
    popper-class="kb-gs-guide-popper"
    trigger="click"
    virtual-triggering
  >
    <div class="kb-gs-guide" data-testid="kb-gs-guide">
      <p class="kb-gs-guide__title">试试全局搜索</p>
      <p class="kb-gs-guide__desc">
        按 Ctrl / ⌘ +
        K，或点击这个放大镜，可以跨集群、跨资源类型搜索对象（Pod、Deployment、Service…）
      </p>
      <div class="kb-gs-guide__actions">
        <el-button
          :icon="EpSearch"
          data-testid="kb-gs-guide-try"
          size="small"
          type="primary"
          @click="onGuideTry"
        >
          试试看
        </el-button>
        <el-button
          :icon="EpCheck"
          data-testid="kb-gs-guide-dismiss"
          size="small"
          @click="onGuideDismiss"
        >
          知道了
        </el-button>
      </div>
    </div>
  </el-popover>
</template>

<style scoped>
.kb-header-collapse {
  margin: 0 20px 0 0;
}

.kb-breadcrumb-box {
  display: flex;
  align-items: center;
  min-width: 0;
  padding-right: 20px;
}

.kb-breadcrumb-box :deep(.vben-breadcrumb) {
  margin-left: 0;
}

.tool-bar-ri :deep(.el-dropdown-menu__item .el-icon) {
  margin-right: 6px;
}
</style>
