import type { RouteRecordRaw } from 'vue-router';

import { preferences } from '@kubuddy/preferences';

import { OIDC_CALLBACK_PATH } from '#/constants/oidc';

import { KUBUDDY_LOGIN_PATH } from '../constants';

const BasicLayout = () => import('#/layouts/basic.vue');
const AuthPageLayout = () => import('#/layouts/auth.vue');

/** 全局404页面 */
const fallbackNotFoundRoute: RouteRecordRaw = {
  component: () => import('#/views/_core/fallback/not-found.vue'),
  meta: {
    hideInBreadcrumb: true,
    hideInMenu: true,
    hideInTab: true,
    title: '404',
  },
  name: 'FallbackNotFound',
  path: '/:path(.*)*',
};

/**
 * 「从表单创建」的原地 URL（对齐原版）：
 *   /k8s/{clusterId}/{apiGroup|api}/{version}/namespaces/{namespace}/{resource}
 *
 * 原版每种资源一个专用表单页，URL 就是列表路由原地；本仓复用同一套通用创建页，
 * 为已支持表单的资源显式登记这些路径（参数由 create.vue 的
 * resolveResourceContext 解析）。未登记的资源仍走 /k8s/resource/create?<ctx>。
 */
const CREATE_PAGE_RESOURCES: { group: string; resource: string }[] = [
  { group: 'apps', resource: 'daemonsets' },
  { group: 'apps', resource: 'deployments' },
  { group: 'apps', resource: 'statefulsets' },
  { group: 'batch', resource: 'cronjobs' },
  { group: 'batch', resource: 'jobs' },
  { group: 'api', resource: 'configmaps' },
  { group: 'api', resource: 'services' },
];

const resourceCreateRoutes: RouteRecordRaw[] = CREATE_PAGE_RESOURCES.map(
  ({ group, resource }) => ({
    component: BasicLayout,
    meta: {
      hideInBreadcrumb: true,
      hideInMenu: true,
      hideInTab: true,
      title: '新增对象',
    },
    name: `KubuddyCreate-${group}-${resource}`,
    path: `/k8s/:clusterId/${group}/:version/namespaces/:namespace/${resource}`,
    children: [
      {
        component: () => import('#/views/k8s/resource/create.vue'),
        meta: {
          hideInBreadcrumb: true,
          hideInMenu: true,
          hideInTab: true,
          title: '新增对象',
        },
        name: `KubuddyCreatePage-${group}-${resource}`,
        path: '',
      },
    ],
  }),
);

/**
 * 基本路由：必须存在的那些。
 *
 * KuBuddy 与 vben 的差异：登录页路径是 /login（原版与后端一致），
 * 不是 vben 默认的 /auth/login ⇒ 用 KUBUDDY_LOGIN_PATH 统一。
 */
const coreRoutes: RouteRecordRaw[] = [
  /**
   * 根路由：所有页面的父级容器（BasicLayout）。
   */
  {
    component: BasicLayout,
    meta: {
      hideInBreadcrumb: true,
      title: 'Root',
    },
    name: 'Root',
    path: '/',
    redirect: preferences.app.defaultHomePath,
    children: [],
  },
  {
    component: AuthPageLayout,
    meta: {
      hideInMenu: true,
      hideInTab: true,
      title: 'Authentication',
    },
    name: 'Authentication',
    path: KUBUDDY_LOGIN_PATH,
    children: [
      {
        component: () => import('#/views/_core/authentication/login.vue'),
        meta: {
          hideInMenu: true,
          hideInTab: true,
          // 空标题 ⇒ 浏览器标题就是「KuBuddy」（原版登录页标题即 KuBuddy，
          // 而 vben 默认会拼成「登录 - KuBuddy」）。
          title: '',
        },
        name: 'Login',
        path: '',
      },
    ],
  },
  {
    component: AuthPageLayout,
    meta: {
      hideInMenu: true,
      hideInTab: true,
      title: 'OIDC 登录',
    },
    name: 'OidcCallbackLayout',
    path: OIDC_CALLBACK_PATH,
    children: [
      {
        component: () =>
          import('#/views/_core/authentication/oidc-callback.vue'),
        meta: {
          hideInMenu: true,
          hideInTab: true,
          title: '',
        },
        name: 'OidcCallback',
        path: '',
      },
    ],
  },
  /**
   * 原版 dist 里的**纯重定向路由**：
   *   `{path:"/kuboard/settings/support", redirect:"/config/license"}`（无 name / meta）。
   *
   * 后端菜单树里没有它（原版也不是菜单项），但运行态路由表里存在 ⇒ 直接访问要落到
   * 授权文件页。原版全量路由里这类 redirect-only 路由只有这一条。
   *
   * ⚠ 不能放进 accessRoutes（`staticRoutes`）：vben 的 generateAccessible 要求
   *   权限路由**带 component**，纯 redirect 记录会被丢弃 ⇒ 实测落到 404 页。
   */
  {
    meta: {
      hideInBreadcrumb: true,
      hideInMenu: true,
      hideInTab: true,
      title: '支持',
    },
    name: 'KuboardSettingsSupport',
    path: '/kuboard/settings/support',
    redirect: '/config/license',
  },
  /**
   * 通用「新增 K8s 对象」表单页 —— 全仓**唯一**一条隐藏的创建路由。
   *
   * 原版每种资源各有独立表单页，路径是
   *   /k8s/{clusterId}/{apiGroup==''?'api/v1':apiVersion}[/namespaces/{ns}]/{resource}
   * 本仓只有一套通用创建页 ⇒「新增」弹窗选「从表单创建」时跳到这里，上下文走 query。
   *
   * ⚠ 此前是 menu-adapter 给 86 个资源页各注入一条 `{资源页路径}/create`，
   *    那与原件不符（原件根本没有这些路由，新增是 el-dialog）⇒ 已改成这一条。
   */
  {
    component: BasicLayout,
    meta: {
      hideInBreadcrumb: true,
      hideInMenu: true,
      hideInTab: true,
      title: '新增对象',
    },
    name: 'KubuddyResourceCreate',
    path: '/k8s/resource/create',
    children: [
      {
        component: () => import('#/views/k8s/resource/create.vue'),
        meta: {
          hideInBreadcrumb: true,
          hideInMenu: true,
          hideInTab: true,
          title: '新增对象',
        },
        name: 'KubuddyResourceCreatePage',
        path: '',
      },
    ],
  },
  ...resourceCreateRoutes,
  {
    component: () => import('#/views/_core/fallback/forbidden.vue'),
    meta: {
      hideInMenu: true,
      hideInTab: true,
      title: '无权访问',
    },
    name: 'Forbidden',
    path: '/403',
  },
  {
    /**
     * 原版存在 `/layout` 路由并重定向到首页（实测 /layout → /home/index，且
     * `/layout?x=1` → `/home/index?x=1`，query 保留）。复刻端此前无此路由 ⇒
     * 落到 404 页，v12 全量对拍里表现为 `/layout` 表头不一致。
     */
    meta: {
      hideInMenu: true,
      hideInTab: true,
      title: 'layout',
    },
    name: 'KubuddyLayoutRedirect',
    path: '/layout',
    // 原版保留 query（实测 /layout?x=1 → /home/index?x=1）；字符串 redirect 会丢 query ⇒ 用函数形式
    redirect: (to) => ({ path: '/home/index', query: to.query }),
  },
  {
    /**
     * 显式 `/404` —— 活体原版（v4.3.7.1）的路由表里有这一条
     * （全量对拍里表现为「仅原版有 /404」）。
     *
     * 复刻此前只有通配兜底 `/:path(.*)*`，行为等价但**路由表少一条**，
     * 对拍与「按路由遍历」的工具都会看到这条差。这里补成显式路由。
     */
    component: () => import('#/views/_core/fallback/not-found.vue'),
    meta: {
      hideInBreadcrumb: true,
      hideInMenu: true,
      hideInTab: true,
      title: '404',
    },
    name: 'NotFound',
    path: '/404',
  },
  {
    component: () => import('#/views/_core/fallback/internal-error.vue'),
    meta: {
      hideInMenu: true,
      hideInTab: true,
      title: '服务器错误',
    },
    name: 'ServerError',
    path: '/500',
  },
];

export { coreRoutes, fallbackNotFoundRoute };
