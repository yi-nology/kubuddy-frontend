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

/** 列表每页条数（服务端分页的 pageSize）。 */
export const LIST_PAGE_SIZE = 20;

/** 分页档位（与原版 el-pagination 的下拉档位一致）。 */
export const LIST_PAGE_SIZES = [10, 20, 50, 100];
