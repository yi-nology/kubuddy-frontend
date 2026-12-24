/**
 * 全局搜索结果的目标路径解析（#88）。
 *
 * 后端菜单里 k8s 路由有三族：
 *   · 列表页：`/k8s/{apiGroup|api}/{resource}`（内建资源）
 *   · CR 列表页：`/k8s/cr/{apiGroup}/{resource}`（定制资源，无详情页）
 *   · 详情页：`/k8s/:clusterId/{apiGroup|api}/:version[/namespaces/:namespace]/{resource}/:name`
 *     仅对 `hasDetailsPage` 的资源生成（events / CRD / CR 没有）。
 *
 * 因此不能假设 `objectDetailPath` 或内建列表路径一定存在，必须用
 * `router.resolve` 检查是否命中真实路由（命中兜底 `FallbackNotFound` 视为不存在）。
 */
export interface RouteResolverLike {
  resolve(path: string): {
    matched?: unknown[];
    meta?: Record<string, any>;
    name?: unknown;
    path: string;
  };
}

/** 路径是否命中真实路由（不是兜底 404）。 */
export function isKnownRoute(router: RouteResolverLike, path: string): boolean {
  if (!path) return false;
  try {
    const resolved = router.resolve(path);
    if (!resolved) return false;
    if (resolved.name === 'FallbackNotFound') return false;
    if (resolved.meta?.isNotFound === true) return false;
    return (resolved.matched?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/** 列表页候选路径（内建在前、CR 在后）。 */
export function listPathCandidates(
  apiGroup: string | undefined,
  resource: string | undefined,
): string[] {
  const group = apiGroup || 'api';
  const res = resource ?? '';
  const candidates: string[] = [];
  if (res) candidates.push(`/k8s/${group}/${res}`);
  if (apiGroup && res) candidates.push(`/k8s/cr/${apiGroup}/${res}`);
  return candidates;
}

/** 解析列表路径：优先命中路由表，都不命中时回落到内建形态。 */
export function resolveListPath(
  router: RouteResolverLike,
  apiGroup: string | undefined,
  resource: string | undefined,
): string {
  const candidates = listPathCandidates(apiGroup, resource);
  for (const path of candidates) {
    if (isKnownRoute(router, path)) return path;
  }
  return candidates[0] ?? `/k8s/${apiGroup || 'api'}/${resource ?? ''}`;
}

/** 解析结果点击目标：详情路由存在则跳详情，否则跳列表（含 CR 列表）。 */
export function resolveHitTarget(
  router: RouteResolverLike,
  detail: null | string,
  apiGroup: string | undefined,
  resource: string | undefined,
): string {
  if (detail && isKnownRoute(router, detail)) return detail;
  return resolveListPath(router, apiGroup, resource);
}
