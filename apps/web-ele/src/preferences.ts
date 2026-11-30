import { defineOverridesPreferences } from '@kubuddy/preferences';

import { SITE_URL } from '#/constants/site';

/**
 * KuBuddy 前端的偏好配置（vben preferences 体系）。
 *
 * 关键点：
 *  - accessMode: 'backend' —— KuBuddy 的路由/菜单**全部由后端下发**
 *    （/api/login.kubuddy.cn/v4/login-menu），由 router/access.ts 转成 vben 路由；
 *  - defaultHomePath: '/home/index' —— 与后端菜单的首页一致；
 *  - enableRefreshToken: false —— KuBuddy 没有 refresh token（只有 login-refresh-token）；
 *  - loginExpiredMode: 'page' —— 令牌过期直接回登录页（原版语义）。
 */
export const overridesPreferences = defineOverridesPreferences({
  app: {
    accessMode: 'backend',
    defaultHomePath: '/home/index',
    dynamicTitle: true,
    enableCheckUpdates: false,
    enableRefreshToken: false,
    locale: 'zh-CN',
    loginExpiredMode: 'page',
    name: 'KuBuddy',
    timezone: 'Asia/Shanghai',
    watermark: false,
  },
  copyright: {
    companyName: 'KuBuddy',
    companySiteLink: SITE_URL,
    date: '2026',
    enable: true,
    icp: '',
    icpLink: '',
  },
  logo: {
    enable: false,
  },
  navigation: {
    accordion: true,
    split: false,
    styleType: 'rounded',
  },
  tabbar: {
    enable: true,
    persist: true,
    showIcon: true,
    styleType: 'plain',
    visitHistory: true,
  },
  theme: {
    mode: 'light',
  },
  widget: {
    fullscreen: true,
    globalSearch: true,
    languageToggle: true,
    lockScreen: false,
    notification: true,
    refresh: true,
    sidebarToggle: true,
    themeToggle: true,
    timezone: false,
  },
});
