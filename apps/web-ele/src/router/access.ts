import type { Router } from 'vue-router';

import type {
  ComponentRecordType,
  GenerateMenuAndRoutesOptions,
  UserInfo,
} from '@kubuddy/types';

import { generateAccessible } from '@kubuddy/access';
import { preferences } from '@kubuddy/preferences';
import { useAccessStore } from '@kubuddy/stores';

import { ElMessage } from '#/adapter/element-plus';
import { getAllMenusApi } from '#/api/core/menu';
import { BasicLayout, IFrameView } from '#/layouts';
import { useMenuStore } from '#/store/menu';
import { resolveLoginRedirect } from '#/utils/oidc';

import { convertKubuddyMenu } from './menu-adapter';
import { accessRoutes } from './routes';

const forbiddenComponent = () => import('#/views/_core/fallback/forbidden.vue');

/**
 * 生成可访问路由与菜单。
 *
 * KuBuddy 的路由/菜单**全部由后端下发**（login-menu），
 * 这里用 vben 的 backend 权限模式承接：fetchMenuListAsync 拉后端菜单，
 * 转成 vben 路由记录后由 generateAccessible 统一生成路由与菜单树。
 */
async function generateAccess(options: GenerateMenuAndRoutesOptions) {
  const pageMap: ComponentRecordType = import.meta.glob('../views/**/*.vue');

  const layoutMap: ComponentRecordType = {
    BasicLayout,
    IFrameView,
  };

  return await generateAccessible(preferences.app.accessMode, {
    ...options,
    fetchMenuListAsync: async () => {
      const data = await getAllMenusApi();
      const menuStore = useMenuStore();
      menuStore.setMenuData(
        data?.menus ?? [],
        data?.globalSettings ?? {},
        data?.accessRules ?? [],
      );
      return convertKubuddyMenu(data?.menus ?? []);
    },
    // 可以指定没有权限跳转403页面
    forbiddenComponent,
    // 如果 route.meta.menuVisibleWithForbidden = true
    layoutMap,
    pageMap,
  });
}

// 登录成功和刷新页面共用同一条路由注册路径。冷启动时菜单尚未下发，
// 此时提前 resolve 会把合法的动态路由误判为 404。
export async function ensureAccessRoutes(router: Router, roles: string[] = []) {
  const accessStore = useAccessStore();
  if (accessStore.isAccessChecked) return;
  const { accessibleMenus, accessibleRoutes } = await generateAccess({
    roles,
    router,
    routes: accessRoutes,
  });
  accessStore.setAccessMenus(accessibleMenus);
  accessStore.setAccessRoutes(accessibleRoutes);
  accessStore.setIsAccessChecked(true);
}

export async function navigateAfterLogin(
  router: Router,
  userInfo: UserInfo,
  target: unknown,
) {
  await ensureAccessRoutes(router, userInfo.roles);
  const { path, fallback } = resolveLoginRedirect(
    router,
    target,
    userInfo.homePath || preferences.app.defaultHomePath,
  );
  if (fallback) ElMessage.warning('无权访问您刚才打开的页面，已返回首页');
  await router.replace(path);
}
