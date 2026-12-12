import type { Router } from 'vue-router';

import { preferences } from '@kubuddy/preferences';
import { useAccessStore, useUserStore } from '@kubuddy/stores';
import { startProgress, stopProgress } from '@kubuddy/utils';

import { OIDC_CALLBACK_PATH } from '#/constants/oidc';
import { accessRoutes, coreRouteNames } from '#/router/routes';
import { useAuthStore } from '#/store';

import { generateAccess } from './access';
import { KUBUDDY_LOGIN_PATH } from './constants';

/**
 * 匿名可访问的路径白名单（对齐原版路由守卫）。
 *
 * 原版：`const tSe = ["/500", "/login/oidc-callback"]`（index-BKoGh5c-.js）。
 * 登录页 /login 本身在守卫里单独处理（`e.path.toLocaleLowerCase() === el` 分支先于白名单），
 * 不在此列 —— 否则匿名访问 /login 会被自己的重定向规则打转。
 */
const PUBLIC_PATHS = new Set(['/500', OIDC_CALLBACK_PATH]);

/**
 * 通用守卫配置
 * @param router
 */
function setupCommonGuard(router: Router) {
  // 记录已经加载的页面
  const loadedPaths = new Set<string>();

  router.beforeEach((to) => {
    to.meta.loaded = loadedPaths.has(to.path);

    // 页面加载进度条
    if (!to.meta.loaded && preferences.transition.progress) {
      startProgress();
    }
    return true;
  });

  router.afterEach((to) => {
    // 记录页面是否加载,如果已经加载，后续的页面切换动画等效果不在重复执行

    loadedPaths.add(to.path);

    // 关闭页面加载进度条
    if (preferences.transition.progress) {
      stopProgress();
    }
  });
}

/**
 * 权限访问守卫配置
 * @param router
 */
function setupAccessGuard(router: Router) {
  router.beforeEach(async (to, from) => {
    const accessStore = useAccessStore();
    const userStore = useUserStore();
    const authStore = useAuthStore();

    // 基本路由，这些路由不需要进入权限拦截
    if (coreRouteNames.includes(to.name as string)) {
      if (to.path === KUBUDDY_LOGIN_PATH && accessStore.accessToken) {
        return decodeURIComponent(
          (to.query?.redirect as string) ||
            userStore.userInfo?.homePath ||
            preferences.app.defaultHomePath,
        );
      }
      //
      // 匿名可访问的白名单（对齐原版）。
      //
      // 原版路由守卫（index-BKoGh5c-.js）：
      //   const tSe = ["/500", "/login/oidc-callback"];
      //   if (tSe.includes(e.path)) return n();          // 白名单 ⇒ 直接放行
      //   if (!r.token) return n(AT(e.fullPath));        // 其余一律跳 /login?to=<fullPath>
      //
      // ⇒ 原版只有 /500 与 OIDC 回调页能匿名打开；**/403、/404 与兜底路由**
      //   在未登录时都跳登录页（本地实测：原版 /403 页面上是登录表单的
      //   「登录 / 重置」按钮，而不是 403 页）。复刻此前把 coreRouteNames 整体放行
      //   ⇒ 匿名访问 /403、/404 会直接渲染错误页，与原版不一致。
      if (
        !accessStore.accessToken &&
        to.path !== KUBUDDY_LOGIN_PATH &&
        !PUBLIC_PATHS.has(to.path.toLocaleLowerCase())
      ) {
        return {
          path: KUBUDDY_LOGIN_PATH,
          //
          // 原版用的是 `to`，且**传的是原始路径**（AT(): {path:"/login", query:{to: fullPath}}），
          // 编码由 vue-router 做一次。
          //
          // ⚠️ 这里不能自己先 encodeURIComponent：vue-router 序列化 query 时会再编码一次
          //   ⇒ 线上实测得到 `/login?to=%252F404`（双重编码），而登录页读 query 时
          //   **只解码一次**（上游 Jf 也不解码）⇒ 登录后跳转会拿到字面量 "%2F404"。
          //   这里传原始路径，最终 URL 为 `/login?to=%2F404`，与原版一致。
          query: { to: to.fullPath },
          replace: true,
        };
      }
      return true;
    }

    // accessToken 检查
    if (!accessStore.accessToken) {
      // 明确声明忽略权限访问权限，则可以访问
      if (to.meta.ignoreAccess) {
        return true;
      }

      // 没有访问权限，跳转登录页面
      if (to.fullPath !== KUBUDDY_LOGIN_PATH) {
        return {
          path: KUBUDDY_LOGIN_PATH,
          // 如不需要，直接删除 query
          //
          // 原版守卫统一用 `to`（AT(): query:{to: fullPath}，**原始路径**）；
          // 复刻历史上写的是 `redirect` 且自己先编码了一次 ⇒ 登录页拿到的仍是
          // 编码串（登录页只解一次）。此处改为与原版一致的 `to` + 原始路径
          // （登录页 `to` 优先、`redirect` 兜底，两边都能读）。
          query:
            to.fullPath === preferences.app.defaultHomePath
              ? {}
              : { to: to.fullPath },
          // 携带当前跳转的页面，登录后重新跳转该页面
          replace: true,
        };
      }
      return to;
    }

    // 是否已经生成过动态路由
    if (accessStore.isAccessChecked) {
      return true;
    }

    // 生成路由表
    // 当前登录用户拥有的角色标识列表
    const userInfo = userStore.userInfo || (await authStore.fetchUserInfo());
    const userRoles = userInfo.roles ?? [];

    // 生成菜单和路由
    const { accessibleMenus, accessibleRoutes } = await generateAccess({
      roles: userRoles,
      router,
      // 则会在菜单中显示，但是访问会被重定向到403
      routes: accessRoutes,
    });

    // 保存菜单信息和路由信息
    accessStore.setAccessMenus(accessibleMenus);
    accessStore.setAccessRoutes(accessibleRoutes);
    accessStore.setIsAccessChecked(true);
    const redirectPath = (from.query.redirect ??
      (to.path === preferences.app.defaultHomePath
        ? userInfo.homePath || preferences.app.defaultHomePath
        : to.fullPath)) as string;

    const resolved = router.resolve(decodeURIComponent(redirectPath));
    /**
     * 首页分支用的是「配置里的 homePath」而不是 to.fullPath ⇒ query/hash 会被丢掉。
     * 原版会保留（实测 /home/index?x=1 → /home/index?x=1，/layout?x=1 → /home/index?x=1）
     * ⇒ 仅在这一支（且不是登录回跳）里把原 query/hash 补回来。
     */
    if (!from.query.redirect && to.path === preferences.app.defaultHomePath) {
      resolved.query = to.query;
      resolved.hash = to.hash;
    }

    return {
      ...resolved,
      replace: true,
    };
  });
}

/**
 * 项目守卫配置
 * @param router
 */
function createRouterGuard(router: Router) {
  /** 通用 */
  setupCommonGuard(router);
  /** 权限访问 */
  setupAccessGuard(router);
}

export { createRouterGuard };
