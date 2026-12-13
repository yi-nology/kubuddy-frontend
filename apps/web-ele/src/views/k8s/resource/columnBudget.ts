/**
 * 列宽预算 —— 逐字复刻原版 dist 的 `columnBudget` chunk
 * （原版产物 `assets/js/columnBudget-Cdudr-7b.js`，2026-12-13 取证）。
 *
 * 背景：原版每个 K8s 资源页都带「**自适应列**」——资源专属的可选列默认
 * `isShow:false`，运行时按**表格实际内容宽**决定是否显示
 * （原版 `assets/js/useAdaptiveColumns-CrVk1_gD.js`：ResizeObserver 监听表格，
 * 量 `.el-table .el-scrollbar__wrap` 的 clientWidth，再按预算挑列）。
 *
 * 复刻是「一套通用资源页 + 一张描述表」⇒ 原来把这套判定整个丢了，
 * 于是原版 1920 宽下出现的列（工作负载的「镜像」/「策略」、RBAC 的「操作范围」）
 * 复刻恒不出现。把这套判定搬过来，可选列即可按**原版口径**显隐。
 *
 * 判定规则（逐字照抄原版）：
 *   base = 56(勾选列) + 260(名称列) + 120
 *          + (名称空间列 ? 140 : 0)
 *          + 100(创建时间列)
 *          + (宽屏 ? 该页操作列宽 : 202)
 *          + 本页自有列宽合计（展开列恒 48 + 该页专属列）
 *   可选列按**原版 optional 数组顺序**贪心挑：
 *   base + 已选列宽 + 本列宽 <= 表格内容宽 ⇒ 选中。
 *
 * ⚠️ 实测校准（原版 2026-12-13 活体，1920/1600/1280 三档 × 3 类资源 = 9/9 吻合）：
 *   1920 → 表格内容宽 1397 ⇒ deployments 出现「镜像」、statefulsets/daemonsets 出现
 *          「策略」、rbac roles 出现「操作范围」；
 *   1600 → 1077、1280 → 757 ⇒ 三类资源的可选列**全部不出现**。
 */

/** 原版 columnBudget 的常量（逐字）。 */
export const COLUMN_BUDGET = {
  /** 勾选列宽（原版 T）。 */
  selectionWidth: 56,
  /** 名称列基准宽（原版 p() 里写死 260）。 */
  nameColumnWidth: 260,
  /** 通用最小宽（原版 _）。 */
  minColumnWidth: 120,
  /** 名称空间列额外宽（原版 m）。 */
  namespacedWidth: 140,
  /** 创建时间列宽（原版 C）。 */
  creationTimeWidth: 100,
  /** 非宽屏时的操作列宽（原版 M）。 */
  narrowOperationWidth: 202,
} as const;

/** 宽屏断点：原版 isWide 口径（与复刻 actionColLimits 的断点同值）。 */
export const WIDE_VIEWPORT = 1920;

/** 可选列（field = 列的 field；minWidth = 原版该列的 width/minWidth）。 */
export interface OptionalColumn {
  field: string;
  minWidth: number;
}

/** 某资源类型的自适应档案（取自原版该页 chunk）。 */
export interface AdaptiveProfile {
  /** 本页自有列宽合计（不含通用列；展开列恒 48）。 */
  ownWidth: number;
  /** 可选列；**顺序即原版 optional 数组顺序**（贪心挑选按此序）。 */
  optional: OptionalColumn[];
  /** 原版该页宽屏时的操作列宽。 */
  operationColumnWidth: number;
}

/** 原版 columnBudget.d()：宽屏用传入值，非宽屏用 202。 */
export function operationWidth(isWide: boolean, wideWidth: number): number {
  return isWide ? wideWidth : COLUMN_BUDGET.narrowOperationWidth;
}

/** 原版 columnBudget.p() + I()：页面级基础宽。 */
export function baseMinWidth(opts: {
  isWide: boolean;
  namespaced: boolean;
  operationColumnWidth: number;
  ownWidth: number;
}): number {
  const { namespaced, isWide, operationColumnWidth, ownWidth } = opts;
  return (
    COLUMN_BUDGET.selectionWidth +
    COLUMN_BUDGET.nameColumnWidth +
    COLUMN_BUDGET.minColumnWidth +
    (namespaced ? COLUMN_BUDGET.namespacedWidth : 0) +
    COLUMN_BUDGET.creationTimeWidth +
    operationWidth(isWide, operationColumnWidth) +
    ownWidth
  );
}

/**
 * 原版 columnBudget.U()：贪心挑出装得下的可选列。
 *
 * @param availableWidth 表格内容宽（实测宽）
 * @param base 基础宽
 * @param optional 可选列（按原版顺序）
 * @returns 选中的列 field 列表
 */
export function pickOptional(
  availableWidth: number,
  base: number,
  optional: OptionalColumn[],
): string[] {
  const picked: string[] = [];
  let used = base;
  for (const col of optional) {
    if (used + col.minWidth <= availableWidth) {
      picked.push(col.field);
      used += col.minWidth;
    }
  }
  return picked;
}

/**
 * 各资源类型的自适应档案。
 *
 * 取证（2026-12-13，原版 dist 各页 chunk）：
 *  - deployments  ：index-CK330gch.js
 *      列 = 展开 48 / 就绪 96 / 镜像 240 / 策略 120；操作列 320；
 *      optional 顺序 = [镜像, 策略]。
 *  - statefulsets ：index-D_HRd2ks.js
 *      列 = 展开 48 / 就绪 110 / 镜像 220 / 策略 110；操作列 320；
 *      optional 顺序 = [策略, 镜像]（**与 deployments 相反** ⇒ 同一预算下
 *      deployments 只出「镜像」、statefulsets 只出「策略」，与原版活体一致）。
 *  - daemonsets   ：index-Q50WvkOb.js（同 statefulsets）。
 *  - roles        ：index-D1ObGq7I.js
 *      列 = 展开 48 / 规则数 90 / 权限范围 170 / 操作范围 160；操作列 240；
 *      optional = [操作范围]。
 */
export const ADAPTIVE_PROFILES: Record<string, AdaptiveProfile> = {
  deployments: {
    ownWidth: 48 + 96,
    optional: [
      { field: 'image', minWidth: 240 },
      { field: 'strategy', minWidth: 120 },
    ],
    operationColumnWidth: 320,
  },
  statefulsets: {
    ownWidth: 48 + 110,
    optional: [
      { field: 'strategy', minWidth: 110 },
      { field: 'image', minWidth: 220 },
    ],
    operationColumnWidth: 320,
  },
  daemonsets: {
    ownWidth: 48 + 110,
    optional: [
      { field: 'strategy', minWidth: 110 },
      { field: 'image', minWidth: 220 },
    ],
    operationColumnWidth: 320,
  },
  roles: {
    ownWidth: 48 + 90 + 170,
    optional: [{ field: 'verbScope', minWidth: 160 }],
    operationColumnWidth: 240,
  },
};

/** 取某资源类型的自适应档案（无 ⇒ 该页没有可选列）。 */
export function adaptiveProfileOf(
  resource: string,
): AdaptiveProfile | undefined {
  return ADAPTIVE_PROFILES[resource];
}
