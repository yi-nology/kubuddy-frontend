<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';

import { LockKeyhole, User } from '@kubuddy/icons';
import { BasicLayout, UserDropdown } from '@kubuddy/layouts';
import { preferences } from '@kubuddy/preferences';
import { useUserStore } from '@kubuddy/stores';

import KuboardClusterPicker from '#/components/KuboardClusterPicker.vue';
import KuboardNotice from '#/components/KuboardNotice.vue';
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
    text: $t('kuboard.profile.title'),
  },
  {
    handler: () => {
      router.push('/profile?tab=password');
    },
    icon: LockKeyhole,
    text: $t('kuboard.profile.password'),
  },
]);

const avatar = computed(() => {
  return userStore.userInfo?.avatar || preferences.app.defaultAvatar;
});

async function handleLogout() {
  await authStore.logout(false);
}
</script>

<template>
  <BasicLayout @clear-preferences-and-logout="handleLogout">
    <template #notification>
      <KuboardNotice />
    </template>
    <!--
      集群选择器放在 header-left-1：
      - vben 的 #timezone 插槽受 preferences.widget.timezone 开关控制（默认 false ⇒ 插槽不渲染）；
      - header-left-N 插槽无条件进 header 的左区，且位置在「刷新」按钮之后、面包屑之前，
        符合 KuBuddy「集群是全局上下文」的语义。
    -->
    <template #header-left-1>
      <KuboardClusterPicker />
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
</style>
