import { requestClient } from '#/api/request';

/** 菜单节点的权限描述。 */
export interface MenuAuth {
  apiGroup?: string;
  cluster?: string;
  namespace?: string;
  resource?: string;
  scopeType?: string;
  verb?: string;
}

/** 菜单节点元信息（Kuboard 原生字段）。 */
export interface MenuMeta {
  activeMenu?: string;
  canCreateFromForm?: boolean;
  canCreateFromYaml?: boolean;
  hasCreatePage?: boolean;
  hasDetailsPage?: boolean;
  hasEditPage?: boolean;
  icon?: string;
  isAffix?: boolean;
  isFull?: boolean;
  isHide?: boolean;
  isKeepAlive?: boolean;
  isLink?: string;
  level?: number;
  svgicon?: string;
  title?: string;
  titleEn?: string;
  [k: string]: unknown;
}

/** 菜单节点（服务端下发）。 */
export interface MenuNode {
  auth?: MenuAuth;
  children?: MenuNode[];
  component?: string;
  meta?: MenuMeta;
  name: string;
  path: string;
}

/** login-menu 响应。 */
export interface LoginMenuData {
  accessRules?: unknown[];
  authTimeAndSign?: Record<string, string>;
  extraData?: Record<string, unknown>;
  globalSettings?: Record<string, unknown>;
  menus?: MenuNode[];
}

/** 拉取登录后的菜单树（路由与侧边栏都由它驱动）。 */
export async function getAllMenusApi() {
  return requestClient.get<LoginMenuData>(
    '/api/login.kuboard.cn/v4/login-menu',
  );
}
