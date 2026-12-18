<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';

import { LockKeyhole, User } from '@kubuddy/icons';
import { BasicLayout, UserDropdown } from '@kubuddy/layouts';
import { preferences } from '@kubuddy/preferences';
import { useUserStore } from '@kubuddy/stores';

import KubuddyClusterPicker from '#/components/KubuddyClusterPicker.vue';
import KubuddyDetailTabs from '#/components/KubuddyDetailTabs.vue';
import KubuddyFooter from '#/components/KubuddyFooter.vue';
import KubuddyGlobalSearch from '#/components/KubuddyGlobalSearch.vue';
import KubuddyNotice from '#/components/KubuddyNotice.vue';
import KubuddyThemeSettings from '#/components/KubuddyThemeSettings.vue';
import { $t } from '#/locales';
import { useAuthStore } from '#/store';

const router = useRouter();
const userStore = useUserStore();
const authStore = useAuthStore();

/** 用户下拉菜单（KuBuddy 语义：个人中心 / 修改密码）。 */
const menus = computed(() => [
  {
    handler: () => {
      router.push('/profile');
    },
    // ⚠️ 用本地组件而非 'lucide:user' 字符串：字符串会走 iconify CDN（内网空白）。
    icon: User,
    text: $t('kubuddy.profile.title'),
  },
  {
    handler: () => {
      router.push('/profile?tab=password');
    },
    icon: LockKeyhole,
    text: $t('kubuddy.profile.password'),
  },
]);

const avatar = computed(() => {
  return userStore.userInfo?.avatar || preferences.app.defaultAvatar;
});

/**
 * 头像菜单「退出登录」/「清除偏好并退出」。
 *
 * ⚠️ 传 **true**（带上 `to=<当前路径>`）：上游登出链逐字是
 * `location.href = "/login?to=" + encodeURI(pathname + search)`
 * ⇒ 重新登录后回到登出前的那一页。复刻端用路由跳转实现，参数口径一致。
 */
async function handleLogout() {
  await authStore.logout(true);
}
</script>

<template>
  <BasicLayout @clear-preferences-and-logout="handleLogout">
    <template #notification>
      <KubuddyNotice />
    </template>
    <!--
      集群选择器放在 header-left-1：
      - vben 的 #timezone 插槽受 preferences.widget.timezone 开关控制（默认 false ⇒ 插槽不渲染）；
      - header-left-N 插槽无条件进 header 的左区，且位置在「刷新」按钮之后、面包屑之前，
        符合 KuBuddy「集群是全局上下文」的语义。
    -->
    <template #header-left-1>
      <KubuddyClusterPicker />
    </template>
    <!--
      全局搜索放 header-left-2（header-left-1 已被集群选择器占用）：
      顶栏插槽是**动态**的（header.vue 按 useSlots() 的键名渲染），
      传了 header-left-2 就会出现在集群选择器右侧、面包屑左侧。
    -->
    <template #header-left-2>
      <KubuddyGlobalSearch />
    </template>
    <!--
      资源详情页的上下文条（集群 / 名称空间 / 详情 + 页签按钮组）：
      原版把「集群名称 k3s43 / 名称空间 alert-platform / 部署详情 alert-platform-api」
      和「详情 / 网络 / YAML / 关联资源」放在**顶栏**面包屑右侧（tool-bar-lf__context），
      正文里没有。43 双侧实测（30895）后从正文移到 header-left-3。
    -->
    <template #header-left-3>
      <KubuddyDetailTabs />
    </template>
    <!-- 顶部「主题设置」：替换 vben 的 ThemeToggle，打开原版 450px 主题抽屉。 -->
    <template #theme-toggle>
      <KubuddyThemeSettings />
    </template>
    <template #footer>
      <KubuddyFooter />
    </template>
    <template #user-dropdown>
      <UserDropdown
        :avatar
        :menus
        :text="userStore.userInfo?.realName || userStore.userInfo?.username"
        :description="userStore.userInfo?.username"
        @logout="handleLogout"
        @clear-preferences-and-logout="handleLogout"
      />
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
  gap: 8px;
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

aside a:has(img[alt='KuBuddy']) > span {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.3px;
}
</style>
