/**
 * 集群列表的筛选纯计算层。
 *
 * 原版口径（43 实测，2026-12-09，/cluster/clusters 首屏筛选项）：
 *   编号 / 集群名称 / 导入方式 / 导入状态 / 集群状态 / 创建时间
 * 复刻此前只有前两项（编号、集群名称）⇒ 本轮补齐后四项。
 *
 * 为什么在前端过滤：本仓集群列表取数是「一次取 1000 条 + 前端切片分页」
 * （index.vue 的 load()），uid/名称本来就是这么筛的；补的四项用同一口径，
 * 避免为 3 个枚举各加一条后端参数（后端其实支持 importType/importStatus/
 * healthStatus，见 biz/service/cluster.go listClusters，但不支持 createTime 区间）。
 */

/** 筛选条件（空串/undefined 表示不限）。 */
export interface ClusterFilters {
  /** 编号（包含匹配）。 */
  uid?: string;
  /** 集群名称（包含匹配）。 */
  name?: string;
  /** 导入方式（精确匹配，如 kubeconfig / token）。 */
  importType?: string;
  /** 导入状态（精确匹配，如 success / importing / failed）。 */
  importStatus?: string;
  /** 集群状态（精确匹配，如 ready / error / unknown）。 */
  healthStatus?: string;
  /** 创建时间下界（毫秒，含）。 */
  createdFrom?: number;
  /** 创建时间上界（毫秒，含）。 */
  createdTo?: number;
}

/** 筛选所需的最小行形状（与 helpers.toRow 的产物兼容）。 */
export interface ClusterFilterRow {
  uid: string;
  name: string;
  importType: string;
  importStatus: string;
  status: string;
  createdAt: number;
}

const has = (v?: string): boolean => Boolean(v && v.trim() !== '');

/** 按条件过滤行（不改动入参）。 */
export function filterClusterRows<T extends ClusterFilterRow>(
  rows: T[],
  filters: ClusterFilters,
): T[] {
  const uid = has(filters.uid) ? String(filters.uid).trim() : '';
  const name = has(filters.name) ? String(filters.name).trim() : '';
  const { createdFrom, createdTo } = filters;
  return rows.filter((row) => {
    if (uid && !row.uid.includes(uid)) return false;
    if (name && !row.name.includes(name)) return false;
    if (has(filters.importType) && row.importType !== filters.importType) {
      return false;
    }
    if (
      has(filters.importStatus) &&
      row.importStatus !== filters.importStatus
    ) {
      return false;
    }
    if (has(filters.healthStatus) && row.status !== filters.healthStatus) {
      return false;
    }
    if (typeof createdFrom === 'number' && row.createdAt < createdFrom) {
      return false;
    }
    if (typeof createdTo === 'number' && row.createdAt > createdTo)
      return false;
    return true;
  });
}

/** 日期区间（el-date-picker 的 [start, end] 毫秒）⇒ 上下界；空则都不限。 */
export function createdAtBounds(range: [number, number] | null | undefined): {
  createdFrom?: number;
  createdTo?: number;
} {
  if (!range || range.length !== 2) return {};
  const [from, to] = range;
  if (typeof from !== 'number' || typeof to !== 'number') return {};
  return { createdFrom: from, createdTo: to };
}
