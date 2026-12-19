import { createApp, watchEffect } from 'vue';

import { registerAccessDirective } from '@kubuddy/access';
import { registerLoadingDirective } from '@kubuddy/common-ui';
import { preferences } from '@kubuddy/preferences';
import { initStores } from '@kubuddy/stores';
import '@kubuddy/styles';
import '@kubuddy/styles/ele';

import { useTitle } from '@vueuse/core';

import { setForbiddenHandler } from '#/api/forbidden-handler';
import { setHttpErrorHandler } from '#/api/http-error-handler';
import { $t, setupI18n } from '#/locales';
import { installGlobalErrorHandlers } from '#/utils/global-errors';
import {
  scheduleHttpErrorToast,
  showForbiddenToast,
} from '#/utils/http-error-toast';
import { appLogger, nowMs } from '#/utils/logger';

import { initComponentAdapter } from './adapter/component';
import { registerElementPlus } from './adapter/element-plus';
import App from './app.vue';
import { router } from './router';

// ⚠️ vxe-table 插件（全局配置 + 表单桥接）**故意不在这里静态导入**：
//   它会把整个表格引擎（vxe-table 714KB + vxe-pc-ui + 样式 304KB）拉进**入口图**，
//   于是登录页/首页这种没有表格的页面也要下载它。
//   改为「随第一个使用 VbenVxeGrid 的页面按需加载」——
//   页面 import '#/adapter/vxe-table' 时模块会先执行 setupVbenVxeTable(...)，
//   再导出 useVbenVxeGrid，顺序天然正确。
//   ⚠️ 前提：所有表格页都必须从 '#/adapter/vxe-table' 引 useVbenVxeGrid（勿从 '@kubuddy/plugins' 引）。

async function bootstrap(namespace: string) {
  const startedAt = nowMs();
  appLogger.info('应用启动', {
    version: import.meta.env.VITE_APP_VERSION,
  });

  // 初始化组件适配器
  await initComponentAdapter();

  // ⚠️ 表单组件（vben schema 表单引擎）**故意不在这里初始化**：
  //   initSetupVbenForm → @kubuddy/common-ui ⇒ 整个表单引擎（use-vben-form 195KB）
  //   会进**入口图**，于是登录页/首页这种没有表格的页面也要下载它。
  //   真正用到 schema 表单的是**表格页的搜索表单**，而表格引擎本来就是
  //   按需加载的 ⇒ 把初始化挪到 adapter/vxe-table.ts（见那里的模块初始化）。

  // // 设置弹窗的默认配置
  // setDefaultModalProps({
  //   fullscreenButton: false,
  // });
  // // 设置抽屉的默认配置
  // setDefaultDrawerProps({
  //   zIndex: 2000,
  // });
  const app = createApp(App);

  // 全局错误兜底（Vue 运行时 / 未处理 Promise / 路由错误）
  // ⚠️ 必须在任何业务代码之前安装：登录页的异步失败也要能被记录。
  installGlobalErrorHandlers(app, { router });

  // HTTP 403 ⇒ 原版弹「权限不足」warning 提示（按响应体 data.required 拼文案）。
  // 走注册回调而不是 request.ts 直接 import：后者会让 element-plus 的 css 进单测图。
  setForbiddenHandler(showForbiddenToast);

  // 其它 HTTP 失败（超时 / 网络错误 / 400…504）⇒ 原版 `uv(e)` + `ra(e,t)` 的全局错误 toast。
  // 延后一个宏任务再弹：页面自己 catch 后弹了 ElMessage.error 就让位（不双弹）。
  setHttpErrorHandler(scheduleHttpErrorToast);

  // 全局注册 Element Plus 组件库（**按需引入**，清单见 adapter/element-plus.ts）。
  //
  // ⚠️ 必须全局注册：vben 自带的 ele 适配器只把 Element Plus 组件注册进
  // **表单 schema 的共享状态**（globalShareState），从不注册到 app 上；
  // vben 自带页面也不用 <el-*> 标签（它们用 Vben* 组件）。
  // 而 KuBuddy 的 27 个业务页面大量使用 <el-table>/<el-form>/<el-select> 等标签，
  // 不注册就会渲染成**未解析的自定义元素**（DOM 里出现字面量 <el-xxx> 标签），
  // 表现为「页面文字在、控件全废」的假绿。
  //
  // 按需而非全量：全量 app.use(ElementPlus) 会把 122 个组件全部打进首屏
  // （实测约 1.1MB 原始体积），而模板实际只用 32 个。
  registerElementPlus(app);

  // 注册Vben提供的v-loading和v-spinning指令
  registerLoadingDirective(app, {
    loading: false, // Vben提供的v-loading指令和Element Plus提供的v-loading指令二选一即可，此处false表示不注册Vben提供的v-loading指令
    spinning: 'spinning',
  });

  // 国际化 i18n 配置
  await setupI18n(app);

  // 配置 pinia-tore
  await initStores(app, { namespace });

  // 安装权限指令
  registerAccessDirective(app);

  // 初始化 tippy
  const { initTippy } = await import('@kubuddy/common-ui/es/tippy');
  initTippy(app);

  // 配置路由及路由守卫
  app.use(router);

  // 配置Motion插件
  const { MotionPlugin } = await import('@kubuddy/plugins/motion');
  app.use(MotionPlugin);

  // 动态更新标题
  watchEffect(() => {
    if (preferences.app.dynamicTitle) {
      const routeTitle = router.currentRoute.value.meta?.title;
      const pageTitle =
        (routeTitle ? `${$t(routeTitle)} - ` : '') + preferences.app.name;
      useTitle(pageTitle);
    }
  });

  app.mount('#app');

  appLogger.info('应用启动完成', {
    durationMs: Math.round(nowMs() - startedAt),
  });
}

export { bootstrap };
