/**
 * 范围树「名称空间预载」的取舍规则。
 *
 * 背景（2026-12-14 43 环境页面回归）：列表页加载时会对**每个集群**打一次
 * `/k8s-api/<uid>/api/v1/namespaces`（范围树的名称空间预载）。43 环境挂了 23 个集群，
 * 其中 2 个导入成功、但**凭据后来失效**（`import_status=success` / `health=error`）
 * ⇒ 每次打开任一列表页都白打 2 次请求、控制台各刷一条 401，
 * 页面回归里也会被判成接口失败。
 *
 * 原守卫只看 `importable`（导入失败才跳过），漏了「导入成功但已失联」这一类。
 * 这里把判定收成纯函数，便于回归测试。
 *
 * ⚠️ 只是**不预载**，不是隐藏：失联集群仍留在范围树里可点选（点选后用户能直接看到
 * apiserver 的报错，这是他要的诊断信息）；而且 ScopeTree 对失败集群本来就有
 * 「会话内不自动重试、重开标签页再试」的机制 ⇒ 凭据修好后重开标签页即恢复。
 */
export interface ScopeClusterOption {
  id: string;
  /** 导入失败的集群（凭据坏掉）连 apiserver 都进不去 ⇒ 不预载。 */
  importable?: boolean;
  name: string;
  /** 已导入成功但健康状态为 error（凭据失效 / apiserver 不可达）⇒ 不预载。 */
  unhealthy?: boolean;
}

/** 是否值得为这个集群预载名称空间。 */
export function shouldPrefetchNamespaces(
  cluster: null | ScopeClusterOption | undefined,
): boolean {
  if (!cluster?.id) return false;
  if (cluster.importable === false) return false;
  if (cluster.unhealthy === true) return false;
  return true;
}
