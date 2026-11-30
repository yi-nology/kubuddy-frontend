export * from '@kubuddy-core/icons';

/**
 * ESC 键图标。
 *
 * ⚠️ 原先是 createIconifyIcon('mdi:keyboard-esc')：iconify 本地没有 mdi collection
 * ⇒ 运行时去 api.simplesvg.com 拉 JSON ⇒ 内网部署全局搜索框的 ESC 角标空白 + 出网。
 * 改用本地 lucide 组件（ISSUE-072 ⑰）。
 */

export { CornerDownLeft as MdiKeyboardEsc } from '@kubuddy-core/icons';
