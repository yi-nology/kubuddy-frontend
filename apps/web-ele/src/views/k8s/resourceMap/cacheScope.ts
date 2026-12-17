/**
 * 资源全景图 cluster-cache 取数的命名空间范围参数。
 *
 * 原版口径（2026-12-17 双侧抓包）：只要当前命名空间筛选非空，所有资源类型的
 * cluster-cache 请求都带重复参数 `clusterIdNamespaces=<cid>/<ns>`（命名空间级
 * 与集群级资源一视同仁）——集群级资源（nodes / namespaces / clusterroles …）
 * 因此返回 0 条、不会画进图；命名空间筛选为空时不带该参数。
 *
 * 数组交给请求层的 `paramsSerializer: 'repeat'` 序列化成重复参数（与 axios
 * 默认的 `key[]=` 不同）。CRD 定义本身（customresourcedefinitions）的取数不
 * 走这里，原版那条请求不带该参数。
 */
export function clusterIdNamespacesParam(
  clusterId: string,
  namespaces: string[],
): { clusterIdNamespaces?: string[] } {
  if (!clusterId || namespaces.length === 0) return {};
  return {
    clusterIdNamespaces: namespaces.map((ns) => `${clusterId}/${ns}`),
  };
}
