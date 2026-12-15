/**
 * auth 列表页的列定义（用户 / 用户组 / 角色三页共用）。
 *
 * 单独成文件：script setup 里不能有具名导出（Vue SFC 编译期报错）。
 */

/** 一列的定义。 */
export interface AuthColumn {
  /** 自适应可选列：表格可用宽度容得下才显示（原版 isShow:false + useAdaptiveColumns）。 */
  adaptive?: boolean;
  field: string;
  /**
   * 弹性列最小宽度（原版 el-table 无 width 列默认 min-width 80）。
   * 只影响渲染最小宽，不计入自适应列宽度预算（预算口径同原版 width ?? minWidth ?? 0，
   * 原版弹性列两者都没写 ⇒ 计 0）。
   */
  flexMinWidth?: number;
  /** 默认隐藏（可经「列设置」打开）。 */
  hidden?: boolean;
  /** 行内插槽名（操作列用）。 */
  slot?: string;
  title: string;
  width?: number;
}
