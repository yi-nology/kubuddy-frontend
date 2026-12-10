/**
 * Release 列表的分页器配置 —— 对齐活体原版的可测落点。
 *
 * 2026-12-10 实测（43 上两侧，`/helm/releases/list`，两侧都是 0 条）：
 *   原版 :footers = **[]**（页脚整个不渲染）
 *   复刻 :footers = `.vxe-pager`「共 0 条记录 1」
 *
 * ⇒ 分页器只在**有行**时渲染。有行时保持原档位（20 条/页，档位 10·20·50·100，
 * 与 k8s 资源页同一口径）。
 */
export interface ReleasePagerConfig {
  enabled: boolean;
  pageSize?: number;
  pageSizes?: number[];
}

/** 按当前行数给出分页器配置。 */
export function releasePagerConfig(rowCount: number): ReleasePagerConfig {
  if (!(rowCount > 0)) return { enabled: false };
  return { enabled: true, pageSize: 20, pageSizes: [10, 20, 50, 100] };
}
