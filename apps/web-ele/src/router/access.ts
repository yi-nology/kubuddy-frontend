import type {
  ComponentRecordType,
  GenerateMenuAndRoutesOptions,
} from '@kubuddy/types';

import { generateAccessible } from '@kubuddy/access';
import { preferences } from '@kubuddy/preferences';

import { getAllMenusApi } from '#/api/core/menu';
import { BasicLayout, IFrameView } from '#/layouts';
import { useMenuStore } from '#/store/menu';

import { convertKuboardMenu } from './menu-adapter';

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
      return convertKuboardMenu(data?.menus ?? []);
    },
    // 可以指定没有权限跳转403页面
    forbiddenComponent,
    // 如果 route.meta.menuVisibleWithForbidden = true
    layoutMap,
    pageMap,
  });
}

export { generateAccess };
