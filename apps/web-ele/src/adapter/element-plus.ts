/**
 * Element Plus **按需引入**注册表（本项目 element-plus 引入的唯一真相源）。
 *
 * 为什么要按需：
 * - 全量 `app.use(ElementPlus)` 会把 122 个组件全部打进首屏：实测首屏
 *   element-plus 约 **1.1MB 原始体积**（es 466KB + button 397KB + tree-select/date-picker/
 *   tooltip/select-v2/motion 等子块），而我们模板实际只用到 **46 个**；
 * - 全量引入还会掩盖「Element Plus 未全局注册」这类问题：未解析的 `<el-xxx>`
 *   在生产构建里被剥掉告警，控制台 0 报错也掩盖不了（ISSUE-072 ② 的假绿）。
 *
 * 纪律：
 * 1. 模板里新增 `<el-xxx>` **必须**在这里登记 ——
 *    `tools/kb_ep_registry_check.mjs` 会在构建前比对，缺一个就红；
 * 2. `v-loading` 指令要单独注册（原先靠 `app.use(ElementPlus)` 顺带注册）；
 * 3. 编程式 API（ElMessage / ElMessageBox / ElNotification）从本模块导出，
 *    **不要从 'element-plus' 根入口 import** —— 根入口会把整库拉回首屏
 *    （构建期门禁同样会拦）。
 * 4. 类型导入（`import type ... from 'element-plus'`）不受此限：编译期即被擦除。
 * 5. 每个登记的组件**都要引它自己目录的** `<dir>/style/css` —— EP 的样式按
 *    **组件目录**拆分，父目录的 style 不带子组件的 css：`form/style/css` 只含
 *    `el-form.css`，`el-form-item.css` 在独立模块 `form-item/style/css` 里。
 *    少引一个，整份子组件样式静默丢失（历史真事故：全站表单行距 18px→0、
 *    label 内边距/行高全无）。门禁按「登记名 → kebab 目录」逐个比对。
 */
import type { App } from 'vue';

import { ElAlert } from 'element-plus/es/components/alert/index';
import { ElBadge } from 'element-plus/es/components/badge/index';
import {
  ElBreadcrumb,
  ElBreadcrumbItem,
} from 'element-plus/es/components/breadcrumb/index';
import {
  ElButton,
  ElButtonGroup,
} from 'element-plus/es/components/button/index';
import { ElCard } from 'element-plus/es/components/card/index';
import {
  ElCheckbox,
  ElCheckboxGroup,
} from 'element-plus/es/components/checkbox/index';
import { ElCol } from 'element-plus/es/components/col/index';
import {
  ElCollapse,
  ElCollapseItem,
} from 'element-plus/es/components/collapse/index';
import { ElColorPicker } from 'element-plus/es/components/color-picker/index';
import { ElConfigProvider } from 'element-plus/es/components/config-provider/index';
import { ElDatePicker } from 'element-plus/es/components/date-picker/index';
import {
  ElDescriptions,
  ElDescriptionsItem,
} from 'element-plus/es/components/descriptions/index';
import { ElDialog } from 'element-plus/es/components/dialog/index';
import { ElDivider } from 'element-plus/es/components/divider/index';
import { ElDrawer } from 'element-plus/es/components/drawer/index';
import {
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu,
} from 'element-plus/es/components/dropdown/index';
import { ElEmpty } from 'element-plus/es/components/empty/index';
import { ElForm, ElFormItem } from 'element-plus/es/components/form/index';
import { ElIcon } from 'element-plus/es/components/icon/index';
import { ElImage } from 'element-plus/es/components/image/index';
import { ElInputNumber } from 'element-plus/es/components/input-number/index';
import { ElInput } from 'element-plus/es/components/input/index';
import { ElLink } from 'element-plus/es/components/link/index';
import { vLoading as ElLoadingDirective } from 'element-plus/es/components/loading/index';
import { ElMessage as ElMessageBase } from 'element-plus/es/components/message/index';
import { ElPagination } from 'element-plus/es/components/pagination/index';
import { ElPopconfirm } from 'element-plus/es/components/popconfirm/index';
import { ElPopover } from 'element-plus/es/components/popover/index';
import { ElProgress } from 'element-plus/es/components/progress/index';
import {
  ElRadio,
  ElRadioButton,
  ElRadioGroup,
} from 'element-plus/es/components/radio/index';
import { ElRow } from 'element-plus/es/components/row/index';
import {
  ElOption,
  ElOptionGroup,
  ElSelect,
} from 'element-plus/es/components/select/index';
import { ElSkeleton } from 'element-plus/es/components/skeleton/index';
import { ElStep, ElSteps } from 'element-plus/es/components/steps/index';
import { ElSwitch } from 'element-plus/es/components/switch/index';
import { ElTable, ElTableColumn } from 'element-plus/es/components/table/index';
import { ElTabPane, ElTabs } from 'element-plus/es/components/tabs/index';
import { ElTag } from 'element-plus/es/components/tag/index';
import {
  ElTimeline,
  ElTimelineItem,
} from 'element-plus/es/components/timeline/index';
import { ElTooltip } from 'element-plus/es/components/tooltip/index';
import { ElTree } from 'element-plus/es/components/tree/index';
import { ElUpload } from 'element-plus/es/components/upload/index';

import { claimLocalErrorToast } from '#/utils/error-toast-claim';

import 'element-plus/es/components/message/style/css';
import 'element-plus/es/components/message-box/style/css';
import 'element-plus/es/components/notification/style/css';
import 'element-plus/es/components/alert/style/css';
import 'element-plus/es/components/badge/style/css';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/button-group/style/css';
import 'element-plus/es/components/card/style/css';
import 'element-plus/es/components/color-picker/style/css';
import 'element-plus/es/components/checkbox/style/css';
import 'element-plus/es/components/checkbox-group/style/css';
import 'element-plus/es/components/collapse/style/css';
import 'element-plus/es/components/collapse-item/style/css';
import 'element-plus/es/components/breadcrumb/style/css';
import 'element-plus/es/components/breadcrumb-item/style/css';
import 'element-plus/es/components/col/style/css';
import 'element-plus/es/components/config-provider/style/css';
import 'element-plus/es/components/date-picker/style/css';
import 'element-plus/es/components/descriptions/style/css';
import 'element-plus/es/components/descriptions-item/style/css';
import 'element-plus/es/components/dialog/style/css';
import 'element-plus/es/components/divider/style/css';
import 'element-plus/es/components/drawer/style/css';
import 'element-plus/es/components/dropdown/style/css';
import 'element-plus/es/components/dropdown-item/style/css';
import 'element-plus/es/components/dropdown-menu/style/css';
import 'element-plus/es/components/empty/style/css';
import 'element-plus/es/components/form/style/css';
import 'element-plus/es/components/form-item/style/css';
import 'element-plus/es/components/icon/style/css';
import 'element-plus/es/components/image/style/css';
import 'element-plus/es/components/input/style/css';
import 'element-plus/es/components/input-number/style/css';
import 'element-plus/es/components/pagination/style/css';
import 'element-plus/es/components/popconfirm/style/css';
import 'element-plus/es/components/popover/style/css';
import 'element-plus/es/components/progress/style/css';
import 'element-plus/es/components/option/style/css';
import 'element-plus/es/components/option-group/style/css';
import 'element-plus/es/components/radio/style/css';
import 'element-plus/es/components/radio-button/style/css';
import 'element-plus/es/components/radio-group/style/css';
import 'element-plus/es/components/row/style/css';
import 'element-plus/es/components/select/style/css';
import 'element-plus/es/components/skeleton/style/css';
import 'element-plus/es/components/step/style/css';
import 'element-plus/es/components/steps/style/css';
import 'element-plus/es/components/switch/style/css';
import 'element-plus/es/components/table/style/css';
import 'element-plus/es/components/table-column/style/css';
import 'element-plus/es/components/tab-pane/style/css';
import 'element-plus/es/components/tabs/style/css';
import 'element-plus/es/components/tag/style/css';
import 'element-plus/es/components/timeline/style/css';
import 'element-plus/es/components/timeline-item/style/css';
import 'element-plus/es/components/tooltip/style/css';
import 'element-plus/es/components/tree/style/css';
import 'element-plus/es/components/upload/style/css';
import 'element-plus/es/components/link/style/css';
import 'element-plus/es/components/loading/style/css';

export { ElMessageBox } from 'element-plus/es/components/message-box/index';
export { ElNotification } from 'element-plus/es/components/notification/index';

/**
 * `ElMessage` 的**包装版**：页面每次弹出一条错误提示，就在认领表里记一笔，
 * 用于让「请求层安排的全局 HTTP 错误提示」让位（详见 `utils/error-toast-claim.ts`）。
 *
 * 为什么只认 `error(...)` 与 `{ type: 'error' }`：全局那条也是 error 类型，
 * 只有页面自己弹的 error 才代表「这次失败已经有人告诉用户了」；
 * success / warning（「已保存」「没有选中行」）不算认领，别拿它压掉真正的失败提示。
 *
 * 全局提示自己弹的那一条在 `runAsGlobalToast` 里调用 ⇒ 不算认领
 * （否则它会把自己压掉、也会压掉同一刻别的失败）。
 *
 * ⚠️ 这里**不能**改 `ElMessageBase` 本身（那是 element-plus 的模块导出），
 * 只在自己的包装对象上转一手，让所有业务代码都从 `#/adapter/element-plus` 取。
 */
function claimThen<T>(run: () => T): T {
  claimLocalErrorToast();
  return run();
}

const messageWrapper = ((options: any, appContext?: any) =>
  typeof options === 'object' && options?.type === 'error'
    ? claimThen(() => ElMessageBase(options, appContext))
    : ElMessageBase(options, appContext)) as typeof ElMessageBase;

messageWrapper.error = ((options: any, appContext?: any) =>
  claimThen(() =>
    ElMessageBase.error(options, appContext),
  )) as typeof ElMessageBase.error;
messageWrapper.primary = ElMessageBase.primary;
messageWrapper.success = ElMessageBase.success;
messageWrapper.warning = ElMessageBase.warning;
messageWrapper.info = ElMessageBase.info;
messageWrapper.install = ElMessageBase.install;

export const ElMessage = messageWrapper;

/** 组件按需导出（页面若要在脚本里直接用某个组件，从这里取，不要从 'element-plus' 根入口取）。 */
export {
  ElAlert,
  ElBadge,
  ElBreadcrumb,
  ElBreadcrumbItem,
  ElButton,
  ElButtonGroup,
  ElCard,
  ElCheckbox,
  ElCheckboxGroup,
  ElCol,
  ElCollapse,
  ElCollapseItem,
  ElColorPicker,
  ElConfigProvider,
  ElDatePicker,
  ElDescriptions,
  ElDescriptionsItem,
  ElDialog,
  ElDivider,
  ElDrawer,
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu,
  ElEmpty,
  ElForm,
  ElFormItem,
  ElIcon,
  ElImage,
  ElInput,
  ElInputNumber,
  ElLink,
  ElOption,
  ElOptionGroup,
  ElPagination,
  ElPopconfirm,
  ElPopover,
  ElProgress,
  ElRadio,
  ElRadioButton,
  ElRadioGroup,
  ElRow,
  ElSelect,
  ElSkeleton,
  ElStep,
  ElSteps,
  ElSwitch,
  ElTable,
  ElTableColumn,
  ElTabPane,
  ElTabs,
  ElTag,
  ElTimeline,
  ElTimelineItem,
  ElTooltip,
  ElTree,
  ElUpload,
};

/** 已注册的组件清单（构建期门禁比对的唯一真相源）。 */
export const EP_COMPONENTS = {
  ElAlert,
  ElBadge,
  ElBreadcrumb,
  ElBreadcrumbItem,
  ElButton,
  ElButtonGroup,
  ElCard,
  ElCheckbox,
  ElCheckboxGroup,
  ElCol,
  ElCollapse,
  ElCollapseItem,
  ElColorPicker,
  ElConfigProvider,
  ElDatePicker,
  ElDescriptions,
  ElDescriptionsItem,
  ElDialog,
  ElDivider,
  ElDrawer,
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu,
  ElEmpty,
  ElForm,
  ElFormItem,
  ElIcon,
  ElImage,
  ElInput,
  ElInputNumber,
  ElLink,
  ElOption,
  ElOptionGroup,
  ElPagination,
  ElPopconfirm,
  ElPopover,
  ElProgress,
  ElRadio,
  ElRadioButton,
  ElRadioGroup,
  ElRow,
  ElSelect,
  ElSkeleton,
  ElStep,
  ElSteps,
  ElSwitch,
  ElTabPane,
  ElTable,
  ElTableColumn,
  ElTabs,
  ElTag,
  ElTimeline,
  ElTimelineItem,
  ElTooltip,
  ElTree,
  ElUpload,
} as const;

/**
 * 注册到 app 上：组件 + v-loading 指令。
 *
 * ⚠️ 必须全局注册：vben 自带的 ele 适配器只把 Element Plus 组件注册进
 * **表单 schema 的共享状态**（globalShareState），从不注册到 app 上；
 * 而 KuBuddy 的业务页面大量使用 `<el-table>/<el-form>/<el-select>` 等标签，
 * 不注册就会渲染成**未解析的自定义元素**（DOM 里出现字面量 `<el-xxx>` 标签）。
 */
export function registerElementPlus(app: App) {
  for (const [name, component] of Object.entries(EP_COMPONENTS)) {
    app.component(name, component);
  }
  // v-loading 指令（原 app.use(ElementPlus) 顺带注册的那一个）
  app.directive('loading', ElLoadingDirective);
}
