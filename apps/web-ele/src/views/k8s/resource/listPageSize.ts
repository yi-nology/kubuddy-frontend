/**
 * 列表页分页口径 —— 对齐 43 集群上**活着的**原版 Kuboard（v4.3.7.1）。
 *
 * 2026-12-07 用真实登录态在原版（:30895）实测 `/k8s/api/pods`，三条判据互相印证：
 *   · 列表请求：
 *     `GET /api/cluster.kuboard.cn/v4/cluster-cache?pageNum=1&pageSize=20&apiGroup=&resource=pods&namespaced=true&orderBy=name&abnormalWorkloadFirst=true`
 *   · 分页器文案：「共 167 条 20条/页 1 2 3 4 5 6 9 前往 页」——167 ÷ 20 ⇒ 9 页
 *   · 表体可见数据行 20（与请求参数一致）
 * 分页档位（点开「20条/页」下拉）：10条/页 / 20条/页 / 50条/页 / 100条/页。
 *
 * ⚠️ 历史教训（别再犯）：2026-12-06 曾把本常量定成 10，理由写的是「原版请求 pageSize=10」。
 *    那次取证取到的是**复刻自身**的请求 —— 两侧路径几乎同形：
 *      原版  /api/cluster.kuboard.cn/v4/cluster-cache?…
 *      复刻  /api/cluster.kubuddy.cn/v4/cluster-cache?…
 *    只差品牌域名，很容易把复刻的值当成原版的值。改回 20 后，复刻同页渲染 20 行、
 *    分页器显示「20条/页 / 9 页」，与原版逐字一致。
 */

/**
 * 列表每页条数（服务端分页的 pageSize）—— 对齐原版 `paginationSizeSource: "auto"`。
 *
 * ⚠️ 上面那段 43 集群的取证（默认 20）与 20 环境实测**不一致**：
 *    2026-12-09 在 20 环境改窗口高度重采原版（每档都重新导航，排除残留状态）：
 *
 *      innerHeight   557  707  757 │ 807  857  907  957 1007 1057 1257 1657
 *      每页条数       10   10   10 │  20   20   20   20   20   20   20   20
 *
 *    ⇒ 10 → 20 的翻转点落在 (757, 807]，且上限是 20
 *      （原版 localStorage `kuboard-global.paginationSize = 20`，source = auto）。
 *
 * 还原公式：能放下的行数 `fit = floor((innerHeight - 300) / 44)`，再**向上**取整到
 * 档位（10/20/50/100），最后被 20 夹住。代入全部观测点：
 *
 *      557 → fit 5  → 10 ✓     807 → fit 11 → 20 ✓
 *      707 → fit 9  → 10 ✓     857 → fit 12 → 20 ✓
 *      757 → fit 10 → 10 ✓    1257 → fit 21 → 50 → 20 ✓
 *                             1657 → fit 30 → 50 → 20 ✓
 *
 * 所以：**默认值随视口高度变化**，不是固定常量（复刻此前写死 20，
 * 在 900 高的窗口下原版是 10 ⇒ 每页行数直接差一倍）。
 */
export function listPageSize(): number {
  const h = typeof window === 'undefined' ? 900 : window.innerHeight;
  const fit = Math.max(0, Math.floor((h - 300) / 44));
  const snapped = Math.max(10, Math.ceil(fit / 10) * 10);
  return Math.min(20, snapped);
}

/** 分页档位（与原版 el-pagination 的下拉档位一致）。 */
export const LIST_PAGE_SIZES = [10, 20, 50, 100];
