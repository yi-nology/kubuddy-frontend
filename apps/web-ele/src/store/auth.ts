import type { Recordable, UserInfo } from '@kubuddy/types';

import type { LoginParams } from '#/api/core/auth';

import { ref } from 'vue';
import { useRouter } from 'vue-router';

import { preferences } from '@kubuddy/preferences';
import { resetAllStores, useAccessStore, useUserStore } from '@kubuddy/stores';

import { defineStore } from 'pinia';

import { loginApi, logoutApi } from '#/api/core/auth';
import { oidcLogout } from '#/api/core/oidc';
import { getUserInfoApi } from '#/api/core/user';
import { setUnauthorizedHandler } from '#/api/request';
import { KUBUDDY_LOGIN_PATH } from '#/router/constants';
import { isOidcToken } from '#/utils/oidc';

/**
 * KuBuddy 认证 store。
 *
 * 与 vben 默认实现的差异：
 *  - 登录口令需 base64 编码（后端解码），userSource 由登录页选择，默认为 'dao'；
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

  /**
   * 登录。
   *
   * `onSuccess` 会收到拉回来的 userInfo（登录页要用它算「登录后跳哪」，
   * 对齐上游 ZBe 的落地路径解析）。
   */
  async function authLogin(
    params: Recordable<any>,
    onSuccess?: (
      userInfo: UserInfo,
      options?: { mfaBindRequired?: boolean },
    ) => Promise<void> | void,
  ) {
    loginLoading.value = true;
    try {
      const result = await loginApi(params as LoginParams);

      // 后端要求 MFA 但本次没带验证码 ⇒ 让登录页展示 TOTP 输入框
      if (result?.mfaRequired && !params?.totpCode) {
        mfaRequired.value = true;
        return {
          mfaBindRequired: false,
          mfaRequired: true,
          userInfo: null as null | UserInfo,
        };
      }

      if (!result?.accessToken) {
        throw new Error('登录失败：服务端未返回访问令牌');
      }

      // 强制绑定 MFA：后端走 HTTP 200 成功分支返回 mfaBindRequired=true
      // （不是抛异常）⇒ 登录成功后必须先去 /profile/mfa，不能回跳原目标。
      const mfaBindRequired = result.mfaBindRequired === true;

      accessStore.setAccessToken(result.accessToken);
      // 续期节流基准（上游登录成功后同款：setTokenRefreshTime(信封 timestamp)）
      accessStore.setTokenRefreshTime(
        result.timestamp ?? new Date().toISOString(),
      );
      mfaRequired.value = false;

      const userInfo = await fetchUserInfo();

      const options = { mfaBindRequired };
      await (onSuccess
        ? onSuccess(userInfo, options)
        : router.push(
            mfaBindRequired
              ? '/profile/mfa'
              : userInfo.homePath || preferences.app.defaultHomePath,
          ));

      return { mfaBindRequired, mfaRequired: false, userInfo };
    } finally {
      loginLoading.value = false;
    }
  }

  /**
   * 登出（对齐上游头像菜单的登出链）。
   *
   * 上游逐字（bundle `index-Bjmm7dPl.js` 的 Avatar setup）：
   *   1. 令牌是 OIDC 登录来的（**JWT 载荷的 source === "oidc"**，不是
   *      userInfo.spec.source）⇒ 先 `POST /api/auth.kuboard.cn/v4/oidc/logout`
   *      取 IdP 的 end_session URL；失败只告警，不阻断；
   *   2. **总是**再调 `POST /api/login.kuboard.cn/v4/logout`（普通登出）；
   *   3. 清令牌；
   *   4. 有 IdP 登出 URL ⇒ `window.location.assign` 跳 IdP（RP-Initiated Logout）；
   *      没有 ⇒ 回 `/login?to=<当前路径>`（上游用 `location.href` 整页跳，
   *      复刻端用路由跳转，差别只在那 300ms 延迟与整页刷新）。
   */
  async function logout(redirect: boolean = true) {
    const token = accessStore.accessToken;
    let idpLogoutUrl: string | undefined;
    if (token && isOidcToken(token)) {
      try {
        const result = await oidcLogout();
        idpLogoutUrl = result?.idpLogoutUrl;
      } catch {
        // 忽略：IdP 侧登出失败也要继续本地登出（上游同款）
      }
    }
    try {
      await logoutApi();
    } catch {
      // 忽略：后端登出失败也要清本地态
    }
    resetAllStores();
    accessStore.setAccessToken(null);
    accessStore.setLoginExpired(false);
    if (idpLogoutUrl) {
      window.location.assign(idpLogoutUrl);
      return;
    }
    const current = router.currentRoute.value;
    await router.replace({
      path: KUBUDDY_LOGIN_PATH,
      // 不能手动 encodeURIComponent：vue-router 序列化 query 时会再编码一次
      // ⇒ /login?to=%252F... 二次编码，登录页只解一次 ⇒ 回跳目标失效（guard.ts 同口径）。
      query: redirect
        ? {
            to: current.fullPath,
          }
        : {},
    });
  }

  async function fetchUserInfo() {
    const userInfo = await getUserInfoApi();
    userStore.setUserInfo(userInfo);
    return userInfo;
  }

  /**
   * 令牌失效（HTTP 401 或信封 code=401）⇒ 清态回登录页。
   *
   * 并发合并由 `api/auth-refresh` 的 `notifyUnauthorized` 负责
   * （首屏几十个请求同时 401 时只执行一次），这里只保证本函数自身幂等：
   * 重复调用不会产生额外副作用（令牌本来就是 null、已经在登录页就不再跳）。
   */
  async function handleUnauthorized() {
    accessStore.setAccessToken(null);
    // resetAllStores 会把各 store（含 accessStore）恢复默认值；原实现之后又调了一次
    // setAccessToken(null)，属重复写入，已删。
    resetAllStores();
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
