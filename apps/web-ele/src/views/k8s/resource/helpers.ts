/**
 * K8s 资源路由推导工具。
 *
 * ⚠️ 后端菜单里的 k8s 路由有**两族形态**（实测实时菜单 257 条）：
 *
 *   族 A（资源浏览页，用户从左侧菜单点进来的）：
 *     /k8s/api/configmaps            /k8s/admissionregistration.k8s.io/validatingwebhookconfigurations
 *     ⇒ { group } 在第 1 段、{ resource } 在第 2 段，**整条路径无路径参数**。
 *
 *   族 B（集群内具体资源页）：
 *     /k8s/:clusterId/api/:version/namespaces/:namespace/pods/:name
 *     ⇒ 第 1 段是 clusterId 路径参数、第 2 段是 api 组、第 3 段是版本。
 *
 * ⇒ 判据用**路由 pattern**（route.matched[0].path）而不是具体 URL：
 *    pattern 第 1 段以 ':' 开头 ⇒ 族 B；否则族 A。
 *    （用具体 URL 判会被「新建页多一段 /create」误判成族 B。）
 */

/** 资源定位信息（族 A / 族 B 通用）。 */
export interface ResourceContext {
  /** API group（'' = core/v1）。 */
  apiGroup: string;
  /** 集群 uid（族 A 无 ⇒ 空，由页面用集群选择器补）。 */
  clusterId: string;
  /** 命名空间（族 A 无 ⇒ 空）。 */
  namespace: string;
  /** 资源名（复数）。 */
  resource: string;
  /** API 版本。 */
  version: string;
}

/** 路由对象里本工具需要的最小形状。 */
export interface RouteLike {
  matched?: { path: string }[];
  params?: Record<string, string | string[]>;
  path: string;
}

/**
 * 取页面路由的 pattern（不含布局层）。
 *
 * ⚠️ 必须取 **最后一个** matched：vben 的路由是「布局路由 + 页面路由」两层，
 *    matched[0] 是布局（path '/'）⇒ 用它判族会永远落到族 A 且 resource 为空。
 */
export function routePatternOf(route: RouteLike): string {
  const matched = route.matched ?? [];
  const last = matched[matched.length - 1];
  return last?.path ?? route.path;
}

/** 取单个路径参数（vue-router 的参数值可能是数组）。 */
function param(params: Record<string, string | string[]>, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

/** 从列表页路由路径推导 (apiGroup, resource)（旧接口，保留兼容）。 */
export function deriveResource(path: string): {
  apiGroup: string;
  resource: string;
} {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] !== 'k8s') return { apiGroup: '', resource: '' };
  const seg = parts[1] ?? '';
  if (seg === 'api') {
    return { apiGroup: '', resource: parts[2] ?? '' };
  }
  return { apiGroup: seg, resource: parts[2] ?? '' };
}

/** 解析 apiVersion（'apps/v1' ⇒ { apiGroup: 'apps', version: 'v1' }）。 */
export function parseApiVersion(apiVersion?: string): {
  apiGroup: string;
  version: string;
} {
  if (!apiVersion) return { apiGroup: '', version: '' };
  const parts = apiVersion.split('/');
  if (parts.length === 1) return { apiGroup: '', version: parts[0] ?? '' };
  return { apiGroup: parts[0] ?? '', version: parts[1] ?? '' };
}

/**
 * 族 B 的 resource 位置：
 *   /k8s/:clusterId/{group}/:version/{resource}…
 *   /k8s/:clusterId/{group}/:version/namespaces/:namespace/{resource}…
 */
function familyBResource(patternSegs: string[]): string {
  const nsIdx = patternSegs.indexOf('namespaces');
  if (nsIdx !== -1) return patternSegs[nsIdx + 2] ?? '';
  return patternSegs[4] ?? '';
}

/**
 * 解析路由 ⇒ 资源定位信息（族 A / 族 B 都覆盖）。
 *
 * 族 A 的路径里没有 clusterId ⇒ clusterId 为空，页面用集群选择器补；
 * 族 B 的 clusterId 来自路径参数。
 */
export function resolveResourceContext(route: RouteLike): ResourceContext {
  const params = route.params ?? {};
  const pattern = routePatternOf(route);
  const patternSegs = pattern.split('/').filter(Boolean);
  const isFamilyB = (patternSegs[1] ?? '').startsWith(':');

  if (isFamilyB) {
    const groupSeg = patternSegs[2] ?? 'api';
    return {
      apiGroup: groupSeg === 'api' ? '' : groupSeg,
      clusterId: param(params, 'clusterId'),
      namespace: param(params, 'namespace'),
      resource: familyBResource(patternSegs),
      version: param(params, 'version') || 'v1',
    };
  }

  const groupSeg = patternSegs[1] ?? 'api';
  return {
    apiGroup: groupSeg === 'api' ? '' : groupSeg,
    clusterId: param(params, 'clusterId'),
    namespace: param(params, 'namespace'),
    resource: patternSegs[2] ?? '',
    version: param(params, 'version') || 'v1',
  };
}

/**
 * Pod 终端页路径（族 B 形态）。
 *
 * 上游 execUrl 形如
 * /k8s/{clusterId}/api/v1/namespaces/{ns}/pods/{pod}/exec?container=xxx
 * ⇒ 复刻端直接跳该路由（后端菜单里注册了同 pattern 的 Pod 终端页）。
 */
export function podExecPath(params: {
  clusterId: string;
  container?: string;
  namespace: string;
  podName: string;
}): string {
  const q = params.container
    ? `?container=${encodeURIComponent(params.container)}`
    : '';
  return `/k8s/${encodeURIComponent(params.clusterId)}/api/v1/namespaces/${encodeURIComponent(params.namespace)}/pods/${encodeURIComponent(params.podName)}/exec${q}`;
}

/** 资源对象详情页路径。 */
export function objectDetailPath(params: {
  apiGroup?: string;
  apiVersion?: string;
  clusterId?: string;
  name?: string;
  namespace?: string;
  resource?: string;
}): null | string {
  const {
    apiGroup: knownGroup,
    apiVersion,
    clusterId,
    name,
    namespace,
    resource,
  } = params;
  if (!clusterId || !name || !resource) return null;
  const parsed = parseApiVersion(apiVersion);
  const apiGroup = parsed.apiGroup || knownGroup || '';
  const version = parsed.version || 'v1';
  const group = apiGroup || 'api';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s/${clusterId}/${group}/${version}${ns}/${resource}/${name}`;
}
