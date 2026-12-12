/**
 * Release 列表的分页器配置 —— 对齐活体原版的可测落点。
 *
 * 原版口径（产物 `index-V_Z4P82Z.js` 反查，`/src/views/k8s/helm/releases/index.vue`）：
 * ```
 * p(ee, { ref_key:"proTable", ref:y, columns:B, "request-api":G,
 *        pagination:!1, "request-error":L, "row-key":"name" }, {...})
 * ```
 * ⇒ `pagination: !1` ⇒ **原版恒不渲染分页器**（与有无行无关）。
 *
 * 2026-12-12 r11 现网复采（两侧同刻，`tools/kb_ab_capture.mjs` + `kb_ab_diff.mjs`）：
 *   原版 pager = {total:-1, pageSize:-1}、pagerText = ""（空）
 *   复刻 pager = {total:1, pageSize:-1}、pagerText = "共 1 条记录 1"
 * ⇒ 之前「0 行不渲染、有行渲染」的口径是**基于 0 行样本的过拟合**，本轮按
 * bundle 证据 + 有行实测收敛为「恒不渲染」。
 */
export interface ReleasePagerConfig {
  enabled: boolean;
  pageSize?: number;
  pageSizes?: number[];
}

/**
 * 原版 `pagination: !1` ⇒ 任何行数都不渲染分页器。
 *
 * @param _rowCount 当前行数（原版不参与判定，保留入参只为调用方语义清晰）
 */
export function releasePagerConfig(_rowCount: number): ReleasePagerConfig {
  return { enabled: false };
}
