export { default as Breadcrumb } from './breadcrumb.vue';
export * from './check-updates';
export { default as AuthenticationColorToggle } from './color-toggle.vue';
export * from './global-search';
export { default as LanguageToggle } from './language-toggle.vue';
export { default as AuthenticationLayoutToggle } from './layout-toggle.vue';
// ⚠️ 不导出 lock-screen：
//   它的 useVbenForm 依赖会把**整个表单引擎（use-vben-form 195KB）**拖进
//   任何 import '@kubuddy/layouts' 的页面图 —— 包括登录页。
//   本 fork 里 LockScreen 组件无人引用（只有 accessStore.isLockScreen 标志位
//   与偏好面板的开关项），故直接从出口摘掉。
//   验证：tools/kb_login_check.mjs 断言登录页不再加载 use-vben-form chunk。
export * from './notification';
export * from './preferences';
export * from './theme-toggle';
export * from './timezone';
export * from './user-dropdown';
