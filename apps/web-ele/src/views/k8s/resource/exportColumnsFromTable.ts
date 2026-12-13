/**
 * CSV 导出列推导 —— 逐字复刻原版产物 `ExportCsvDialog-C91qYcIK.js` 与
 * `index-SI1CU9pZ.js` 的口径（2026-12-13 取证）。
 *
 * 原版规则（两段）：
 *
 * ① **专属列优先**（`index-SI1CU9pZ.js`）：
 *    `Te` = 按 apiGroup+resource 查专属导出列表（nodes 22 / pods 10 / deployments 9，
 *    每列带 `value` 取值函数）；`xe = !!Te`；
 *    `ke = Te ?? ze.columns` ⇒ **有专属列就用专属列，否则用表格当前列**。
 *    `server-export-enabled = xe` ⇒ **只有有专属列的资源，服务端两档
 *    （当前筛选结果 / 全部）才可用**；其余资源这两档被锁（tooltip「服务端稍后支持」）。
 *
 * ② **表格列推导**（同文件 `Ja(apiGroup, resource, tableData)`，逐字）：
 *    遍历表格列定义 `t`：
 *      · 有 `_children`（分组列）⇒ 递归取叶子；
 *      · `type` 属排除集 `["selection","expand","index","radio","operation","sort"]`
 *        或 `exportable === false` ⇒ **跳过**；
 *      · 有 `exportValue` ⇒ 直接用；
 *      · 否则按 `prop` 用取值函数取值；
 *    **当前页数据里所有行都取不到值的列 ⇒ 进 `skipped`（界面展示但不导出）**；
 *    再把专属列 `s` 追加进去（按 key 去重）。
 *    返回 `{columns, skipped}` ⇒ 对话框显示「N 列仅界面展示，不会导出」。
 *
 * ⚠️ 复刻此前只有 3 种硬编码白名单（`exportColumns.ts`），非白名单资源
 *    打开对话框是**空列**（实测「已选 0 / 共 0 · 本页暂无可导出列」）⇒ 半成品。
 */
import { columnsOf } from './columns';

/** 导出的列定义（CSV 首行表头 + 取值键）。 */
export interface ExportColumnDef {
  /** CSV 首行表头。 */
  header: string;
  /** 取值键（与表格行数据的字段同名）。 */
  key: string;
}

/**
 * 原版排除的列类型（`Za = ["selection","expand","index","radio","operation","sort"]`）。
 * 复刻的 vxe 列里：勾选列 `__check`、展开列 `type:'expand'`、操作列 `action`。
 */
const EXCLUDED_COLUMN_TYPES = new Set([
  'checkbox',
  'expand',
  'index',
  'operation',
  'radio',
  'selection',
  'sort',
]);

/** 复刻表格列里这些字段是**界面专用**（勾选 / 展开 / 操作）⇒ 不导出。 */
const NON_EXPORT_FIELDS = new Set(['__check', 'action', 'operation']);

/**
 * 表格列 ⇒ 导出列（逐字照抄原版 `Ja` 的过滤规则）。
 *
 * @param resource 资源名（决定用哪套表格列定义）
 * @param rows 当前页数据行（复刻是 `toRow()` 后的行对象）
 */
export function exportColumnsFromTable(
  resource: string,
  rows: Record<string, any>[],
): { columns: ExportColumnDef[]; skipped: ExportColumnDef[] } {
  const defs = columnsOf(resource);
  const columns: ExportColumnDef[] = [];
  const skipped: ExportColumnDef[] = [];
  const seen = new Set<string>();

  const push = (c: ExportColumnDef) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    columns.push(c);
  };

  for (const def of defs) {
    const type = String((def as any).type ?? '');
    if (type && EXCLUDED_COLUMN_TYPES.has(type)) continue;
    const field = String(def.field ?? '');
    if (!field || NON_EXPORT_FIELDS.has(field)) continue;
    const header = String(def.title ?? field);
    // 原版：当前页数据里所有行都取不到值的列 ⇒ 界面展示但不导出
    const hasValue = rows.some((row) => {
      const v = row?.[field];
      return v !== undefined && v !== null && v !== '';
    });
    if (!hasValue) {
      skipped.push({ header, key: field });
      continue;
    }
    push({ header, key: field });
  }

  return { columns, skipped };
}
