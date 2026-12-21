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
    // 侧栏品牌块（logo + 产品名）。
    //
    // 上游侧栏恒定渲染 img.logo-img(=branding?.favicon) + span.logo-text(=branding?.title)
    // （index-B2288723.js @53997/@54079）⇒ 打开它才是**更接近上游**的形态。
    // 复刻端曾为「库里的 favicon 还是原版 Kuboard 旧标」而先关掉（ISSUE-129）；
    // 2026-12-08 起品牌图标换成 KuBuddy 的 K 标（含 43 上的 branding.favicon），
    // 关闭的理由消失 ⇒ 打开。空值仍回落静态 /logo.svg（store/branding.ts）。
    enable: true,
  },
  header: {
    // 顶栏高度对齐原版 Kuboard（2026-12-11 实测 30895 vs 30893）：
    // 原版 el-header 恒为 56px（--kb-header-height: 56px），
    // vben 默认 50px ⇒ 复刻内容区整体上移 6px。
    // 在**应用级覆盖**（而不是改框架默认 config.ts）——已存过偏好的用户
    // 不会被框架默认值影响，但会被这里的覆盖强制刷成 56px
    // （与同处 sidebar.width=211 的做法一致）。
    height: 56,
  },
  navigation: {
    accordion: true,
    split: false,
    styleType: 'rounded',
  },
  sidebar: {
    // 原版侧栏实测 211（20 环境 pods / configmaps 两页一致），
    // vben 默认 224 ⇒ 复刻此前内容区整体右移 13px。
    width: 211,
    // 原版折叠宽度（实测 main.x=66：65px + 1px 边框）
    collapseWidth: 66,
    // 原版侧栏内没有「固定侧栏」pin 按钮与底部折叠按钮（30895 实测 aside 内只有 logo + 菜单，
    // 折叠由顶栏汉堡按钮控制）⇒ 关掉 vben 的两个侧栏内按钮，并释放其底部 42px 占位。
    collapsedButton: false,
    fixedButton: false,
  },
  /**
   * 标签页栏**关闭**（2026-12-11 用户决定）。
   *
   * 原版 Kuboard 顶部只有一条面包屑（顶栏里是「当前页名 + 汉堡」），没有多标签页；
   * 复刻此前开着 vben 的多标签 ⇒ 每个页面顶部同时出现「面包屑 + 标签页」两条导航
   * （实测 /helm/releases/list：面包屑「应用管理 › Helm Release › Release 列表」
   * + 标签页「首页 | Release 列表」，比原版多 38px 一条）。
   * 关掉后顶部只剩一条面包屑，与原版一致。其余字段保留（上游 schema 需要）。
   */
  tabbar: {
    enable: false,
    persist: false,
    showIcon: true,
    styleType: 'plain',
    visitHistory: false,
  },
  /**
   * 页脚：原版默认显示（主题设置抽屉「页脚」开关默认开），
   * 高度对齐原版 footer 31px；文案由 KubuddyFooter 按品牌 foot 渲染。
   */
  footer: {
    enable: true,
    height: 31,
  },
  theme: {
    // 原版默认「跟随系统」（kuboard-global.isDark = system）
    mode: 'auto',
  },
  widget: {
    // 顶栏由 KubuddyHeader 自绘（对齐原版图标/顺序）：
    // sidebarToggle=false 关掉 VbenAdminLayout 自带的折叠按钮（顶栏另有 #collapseIcon），
    // 其余 widget 开关随之失效（LayoutHeader 不再渲染）。
    fullscreen: true,
    globalSearch: true,
    languageToggle: true,
    lockScreen: false,
    notification: true,
    refresh: true,
    sidebarToggle: false,
    themeToggle: true,
    timezone: false,
  },
});
