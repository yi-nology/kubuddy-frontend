/**
 * auth 列表（用户 / 用户组 / 角色）可选列的宽度预算。
 *
 * 对齐原版 useAdaptiveColumns + columnBudget（取证：原版产物
 * useAdaptiveColumns-CypK6ziS.js / columnBudget-CnNV6G0L.js）：
 *   - 列定义带 isShow:false 的列是「可选列」，默认隐藏；
 *   - baseMinWidth = 除可选列外，所有列 width ?? minWidth ?? 0 之和；
 *   - 贪心挑选可选列：used + minWidth <= availableWidth 才显示。
 * 实测原版 /auth/roles：1440 视口 elWrap=1147 < 998+160=1158 ⇒ 隐藏；
 * 1600 视口 elWrap=1307 ≥ 1158 ⇒ 显示「更新时间」。
 */

export interface AdaptiveColumnLike {
  /** 是否为自适应可选列（原版 isShow:false）。 */
  adaptive?: boolean;
  field: string;
  minWidth?: number;
  width?: number;
}

function colWidth(c: AdaptiveColumnLike): number {
  const w = c.width ?? c.minWidth ?? 0;
  return typeof w === 'number' && Number.isFinite(w) ? w : 0;
}

/** 基准列宽之和（原版 baseMinWidth：不计可选列）。 */
export function baseMinWidth(
  columns: AdaptiveColumnLike[],
  fixedWidth = 0,
): number {
  const sum = columns
    .filter((c) => !c.adaptive)
    .reduce((acc, c) => acc + colWidth(c), fixedWidth);
  return sum;
}

/** 在 availableWidth 下应显示的可选列 field（原版 pickOptional 贪心）。 */
export function pickAdaptiveColumns(
  columns: AdaptiveColumnLike[],
  availableWidth: number,
  fixedWidth = 0,
): string[] {
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return [];
  let used = baseMinWidth(columns, fixedWidth);
  const picked: string[] = [];
  for (const c of columns) {
    if (!c.adaptive) continue;
    const w = colWidth(c);
    if (w <= 0) continue;
    if (used + w <= availableWidth) {
      picked.push(c.field);
      used += w;
    }
  }
  return picked;
}
