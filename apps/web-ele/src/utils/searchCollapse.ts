/**
 * 原版 ProTable SearchForm「筛选区收起」的断点口径（searchCol {xs:1,sm:2,md:2,lg:3,xl:4}，
 * 收起态显示 cols−1 项 —— 操作区占第一行最后一格）。
 *
 * ⚠️ 断点按**窗口宽**（原版 Grid 量 `window.innerWidth`），**xl = 1920**。
 * 由 20 环境原版 5 个实测点钉死（auth/users 探针 + 集群列表探针）：
 *   win1280 → 2 项、win1440 → 2 项、win1600 → 2 项、win1900 → 2 项、win1920 → 3 项。
 *
 * ❌ 「按筛选卡宽 + xl=1200」的旧模型被 win1900 点否决：该点卡宽 1649 → 2 项，
 *    而 1920 视口卡宽 1669 → 3 项 —— 容器模型要求 xl 落在 (1649,1669] 的 20px 缝里，不成立；
 *    窗口模型（1900<1920→lg→2、1920→xl→3）对全部 5 点自洽。
 *    另注意：**列宽自适应**（导入方式可选列）仍按原版 useAdaptiveColumns 量**表格容器宽**，
 *    与这里的筛选收起（窗口宽）不是同一口径，别混用。
 */

/**
 * 视口宽 ⇒ searchCol 列数（**原版 ProTable Grid 的断点表**）。
 *
 * 原版产物（kuboard:v4 的 ProTable chunk）按 window.innerWidth 分档：
 *   <768 → xs(1) ｜ 768–991 → sm(2) ｜ 992–1199 → md(2) ｜ 1200–1919 → lg(3) ｜ ≥1920 → xl(4)
 * ⚠️ md（992–1199）是 **2** 不是 3 —— 原版 chunk 里 md 的 cols 就是 2，
 *    早期实现写成 3（与本文件抬头注释自相矛盾），会让 992–1199 视口多露一项。
 */
export function searchColsForViewport(width: number): number {
  if (width >= 1920) return 4; // xl
  if (width >= 1200) return 3; // lg
  if (width >= 992) return 2; // md
  if (width >= 768) return 2; // sm
  return 1; // xs
}

/**
 * 收起时可见的筛选项数（cols − 1，至少 1）。
 * @param width 视口宽（window.innerWidth）
 * @param fallback 尚未量到宽时的兜底（默认收起的页面用 2，展开态页面不敏感）
 */
export function collapsedItemCount(width: number, fallback = 2): number {
  if (width <= 0) return fallback;
  return Math.max(searchColsForViewport(width) - 1, 1);
}

/** 当前视口宽（SSR 安全：无 window 时给 0，由调用方走 fallback）。 */
export function viewportWidth(): number {
  return typeof window === 'undefined' ? 0 : window.innerWidth;
}
