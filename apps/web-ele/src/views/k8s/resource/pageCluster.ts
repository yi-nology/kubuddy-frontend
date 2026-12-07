/**
 * 「本页属于哪个集群」—— 列表页所有**集群级查询**必须与**列表取数**用同一个集群。
 *
 * 2026-12-07 在 43 上实测到的内部不一致（复刻缺陷）：
 *   · `/k8s/cr/application.kubesphere.io/applications?clusterId=<k3s43>`
 *   · 列表请求 → `cluster-cache?…&resource=applications&clusterIdNamespaces=<k3s43>%2F%2A` ✓ 用了 URL/作用域的集群
 *   · 但 `cluster-cache/resource-name-to-kind?clusterId=<10.44.56.106>` ✗
 *   · 且 `cluster-cache/crd-printer-columns?clusterId=<10.44.56.106>` ✗
 *     ⇒ 打到「当前集群」，那台上没有该 CRD ⇒ 打印列为空 ⇒ **CR 列表页整组额外列消失**
 *       （原版同一页有 repo / workspace / appType / State 四列）。
 *
 * 根因：页面里 `ctx.clusterId` 只从路由段取（CR 路由 `/k8s/cr/{group}/{resource}` 没有集群段）⇒
 * 回落到 `clusterStore.currentId`；而列表取数走的是「作用域」（可从 `?clusterId=` 恢复）。
 * 两条路径各自取值 ⇒ 分叉。
 *
 * 取值优先级（与作用域恢复次序一致，见 index.vue onMounted）：
 *   1. 路由/上下文里的集群（`/k8s/{clusterId}/…` 形态）；
 *   2. 作用域里的集群（`?clusterId=` 恢复出来的那个）；
 *   3. 全局「当前集群」（最后兜底）。
 */
export interface PageClusterInput {
  /** 上下文（路由段）里的集群。 */
  urlClusterId?: string;
  /** 当前作用域所属集群。 */
  scopeClusterId?: string;
  /** 全局「当前集群」。 */
  storeClusterId?: string;
}

/** 取本页所属集群（全空则返回空串，由调用方决定是否再 ensure）。 */
export function resolvePageCluster(input: PageClusterInput): string {
  const pick = (v?: string) => (typeof v === 'string' ? v.trim() : '');
  return (
    pick(input.urlClusterId) ||
    pick(input.scopeClusterId) ||
    pick(input.storeClusterId)
  );
}
