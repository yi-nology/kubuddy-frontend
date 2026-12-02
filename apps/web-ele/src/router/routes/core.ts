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
