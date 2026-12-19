/**
 * 集群 uid → 名称的小表（对齐原版全局 store 的 `clusterNames` 字段）。
 *
 * 为什么单独放一个模块：403 权限提示（`utils/http-error-toast.ts`）是纯 utils，
 * 不能在运行时依赖 pinia store（api 层 → utils → store → api 会成环）。
 * 于是让 store 在拉到集群列表时**顺手写进来**，utils 只读。
 *
 * 语义与原版一致：**查不到就返回 uid 本身**（原版 Kxe：`Us().clusterNames[e] || e`）。
 */
let names: Record<string, string> = {};

/** 记一份集群列表（uid → name）。store/cluster.ts 在 load 成功后调用。 */
export function setClusterNames(list: Array<Record<string, any>>): void {
  const next: Record<string, string> = {};
  for (const c of list ?? []) {
    const uid = String(c?.metadata?.uid ?? c?.uid ?? c?.id ?? '');
    const name = String(c?.metadata?.name ?? c?.name ?? '');
    if (uid && name) next[uid] = name;
  }
  if (Object.keys(next).length > 0) names = next;
}

/** 集群 uid → 名称；没有就返回原 uid（原版同）。 */
export function clusterNameOf(id: string): string {
  return names[id] || id;
}
