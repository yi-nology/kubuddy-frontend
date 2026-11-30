/**
 * auth 列表页的列定义（用户 / 用户组 / 角色三页共用）。
 *
 * 单独成文件：script setup 里不能有具名导出（Vue SFC 编译期报错）。
 */

/** 一列的定义。 */
export interface AuthColumn {
  field: string;
  /** 默认隐藏（可经「列设置」打开）。 */
  hidden?: boolean;
  /** 行内插槽名（操作列用）。 */
  slot?: string;
  title: string;
  width?: number;
}
