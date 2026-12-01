import type { Recordable, UserInfo } from '@kubuddy/types';

import type { LoginParams } from '#/api/core/auth';

import { ref } from 'vue';
import { useRouter } from 'vue-router';

import { preferences } from '@kubuddy/preferences';
import { resetAllStores, useAccessStore, useUserStore } from '@kubuddy/stores';

import { defineStore } from 'pinia';

import { loginApi, logoutApi } from '#/api/core/auth';
import { getUserInfoApi } from '#/api/core/user';
import { setUnauthorizedHandler } from '#/api/request';
import { KUBUDDY_LOGIN_PATH } from '#/router/constants';

/**
 * KuBuddy 认证 store。
 *
 * 与 vben 默认实现的差异：
 *  - 登录口令需 base64 编码（后端解码），userSource 固定 'dao'；
 *  - 后端可能返回 mfaRequired ⇒ 登录页需要再收一次 TOTP；
 *  - 没有 refresh token（KuBuddy 只有 login-refresh-token）⇒ 令牌失效直接回登录页。
 */
export const useAuthStore = defineStore('auth', () => {
  const accessStore = useAccessStore();
  const userStore = useUserStore();
  const router = useRouter();

  const loginLoading = ref(false);
  /** 后端要求 MFA 验证（登录页据此显示 TOTP 输入框）。 */
  const mfaRequired = ref(false);

  async function authLogin(
    params: Recordable<any>,
    onSuccess?: () => Promise<void> | void,
  ) {
    loginLoading.value = true;
    try {
      const result = await loginApi(params as LoginParams);

      // 后端要求 MFA 但本次没带验证码 ⇒ 让登录页展示 TOTP 输入框
      if (result?.mfaRequired && !params?.totpCode) {
        mfaRequired.value = true;
        return { mfaRequired: true, userInfo: null as null | UserInfo };
      }

      if (!result?.accessToken) {
        throw new Error('登录失败：服务端未返回访问令牌');
      }

      accessStore.setAccessToken(result.accessToken);
      mfaRequired.value = false;

      const userInfo = await fetchUserInfo();

      await (onSuccess
        ? onSuccess()
        : router.push(userInfo.homePath || preferences.app.defaultHomePath));

      return { mfaRequired: false, userInfo };
    } finally {
      loginLoading.value = false;
    }
  }

  async function logout(redirect: boolean = true) {
    try {
      await logoutApi();
    } catch {
      // 忽略：后端登出失败也要清本地态
    }
    resetAllStores();
    accessStore.setLoginExpired(false);
    await router.replace({
      path: KUBUDDY_LOGIN_PATH,
      query: redirect
        ? {
            redirect: encodeURIComponent(router.currentRoute.value.fullPath),
          }
        : {},
    });
  }

  async function fetchUserInfo() {
    const userInfo = await getUserInfoApi();
    userStore.setUserInfo(userInfo);
    return userInfo;
  }

  /** 令牌失效（HTTP 401 或信封 code=401）⇒ 清态回登录页。 */
  async function handleUnauthorized() {
    accessStore.setAccessToken(null);
    resetAllStores();
    accessStore.setAccessToken(null);
    if (router.currentRoute.value.path !== KUBUDDY_LOGIN_PATH) {
      await router.replace({
        path: KUBUDDY_LOGIN_PATH,
        query: { redirect: router.currentRoute.value.fullPath },
      });
    }
  }

  function $reset() {
    loginLoading.value = false;
    mfaRequired.value = false;
  }

  // 注册全局 401 回调
  setUnauthorizedHandler(handleUnauthorized);

  return {
    $reset,
    authLogin,
    fetchUserInfo,
    handleUnauthorized,
    loginLoading,
    logout,
    mfaRequired,
  };
});
