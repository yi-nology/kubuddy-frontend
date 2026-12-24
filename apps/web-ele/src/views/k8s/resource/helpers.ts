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
import type { ClusterKindInfo } from '#/api/core/cluster-cache-ext';

import { mapResourceNameToKind } from '#/api/core/cluster-cache-ext';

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
 * 解析路由 ⇒ 资源定位信息（族 A / 族 A′ / 族 B 都覆盖）。
 *
 * 族 A  —— `/k8s/{apiGroup|api}/{resource}`：路径里没有 clusterId ⇒ 为空，
 *          页面用集群选择器补（例：`/k8s/apps/deployments`、`/k8s/api/nodes`）；
 * 族 A′ —— `/k8s/cr/{apiGroup}/{resource}`：**定制资源（CR）列表页**。后端菜单是按
 *          CRD 展开的静态路径（43 环境实测 111 条，例：
 *          `/k8s/cr/monitoring.coreos.com/prometheuses`）⇒ 第 2 段是**字面量 `cr`**，
 *          apiGroup / resource 在第 3、4 段。这条路**没有版本段**（CR 的版本只能由
 *          resource-name-to-kind 的 preferredVersion 给出，见 resolveKindInfo）；
 * 族 B  —— `/k8s/:clusterId/{apiGroup}/{version}/…`：clusterId 来自路径参数。
 *
 * ⚠️ 族 A′ 若按族 A 解析（apiGroup 取第 2 段）会得到 `{apiGroup:'cr',
 *    resource:'monitoring.coreos.com'}` ⇒ 参数全错：列表取到 0 行、打印列也取不到
 *    （43 实测：修前 prometheuses 页只有「名称/命名空间/创建时间」三列且 0 行）。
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
  if (groupSeg === 'cr') {
    return {
      apiGroup: patternSegs[2] ?? '',
      clusterId: param(params, 'clusterId'),
      namespace: param(params, 'namespace'),
      resource: patternSegs[3] ?? '',
      // CR 的版本由 resolveKindInfo(preferredVersion) 补；补上之前留空，
      // 让 fullApiVersion 退回「只有组」的中间态，而不是猜一个 v1。
      version: param(params, 'version'),
    };
  }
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

/* ------------------------------------------------------------------ *
 * Kind ↔ resource 解析（resource-name-to-kind 的客户端缓存）
 *
 * 上游真相源：原版 bundle `k8sList-BThXqX87.js` ——
 *   ```
 *   const R = new Map();                       // 跨请求缓存
 *   let p = R.get(`${cluster}|${apiGroup}|${resource}`);
 *   if (!p) { p = await mapResourceNameToKind(cluster, apiGroup, resource); R.set(key, p); }
 *   v.preferredVersion = p.apiVersion;         // 列表用它定 apiVersion
 *   p.namespaced && (q.namespace = ns || '*');
 *   ```
 * 语义：(a) 失败**不进缓存**（上游 set 在 await 之后）；
 *      (b) 缓存键带集群（不同集群的 preferredVersion 可能不同）；
 *      (c) 无 TTL（与后端 kindMapCache 同口径：正命中永不过期）。
 * ------------------------------------------------------------------ */

/** 解析结果缓存（值可能是进行中的 Promise ⇒ 并发同键只打一次后端）。 */
const KIND_INFO_CACHE = new Map<string, Promise<ClusterKindInfo | null>>();

/**
 * 复数 resource ⇒ `{apiGroup, apiVersion, kind, namespaced}`（失败返回 null）。
 *
 * 用于：把路由给的「版本默认 v1」换成后端权威的 preferredVersion、
 * 把 kind 猜测换成权威 Kind、以及命名空间级判定的兜底。
 */
export function resolveKindInfo(
  clusterId: string,
  apiGroup: string,
  resource: string,
): Promise<ClusterKindInfo | null> {
  if (!clusterId || !resource) return Promise.resolve(null);
  const key = `${clusterId}|${apiGroup}|${resource}`;
  const cached = KIND_INFO_CACHE.get(key);
  if (cached) return cached;
  const pending = mapResourceNameToKind({ apiGroup, clusterId, resource })
    .then((res) => res ?? null)
    .catch(() => {
      // 失败不留哨兵：下次进入页面允许重试（对齐上游「await 之后才 set」）。
      KIND_INFO_CACHE.delete(key);
      return null;
    });
  KIND_INFO_CACHE.set(key, pending);
  return pending;
}

/**
 * 归一成 apiVersion **全形态**（'apps/v1' / 'v1'）。
 *
 * ⚠️ 实测（43 环境 2026-12-02）：`kind-to-resource-name` / `resource-name-to-kind`
 * 返回的 `apiVersion` **本身就是全形态**（`{"apiGroup":"apps","apiVersion":"apps/v1"}`），
 * 不是纯版本号 —— 早期按纯版本号拼 `${group}/${apiVersion}` 会拼出 `apps/apps/v1`。
 * 这里只在确实缺组时才补组。
 */
export function fullApiVersion(
  info: ClusterKindInfo | null,
  fallbackGroup: string,
  fallbackVersion: string,
): string {
  const raw = info?.apiVersion ?? '';
  if (raw.includes('/')) return raw;
  const group = info ? info.apiGroup : fallbackGroup;
  const version = raw || fallbackVersion;
  return group ? `${group}/${version}` : version;
}

/** 归一成「仅版本号」（拼 apiserver 路径要用这个形态）。 */
export function versionOnly(apiVersion: string): string {
  const index = apiVersion.indexOf('/');
  return index === -1 ? apiVersion : apiVersion.slice(index + 1);
}

/**
 * 判定「该资源是否命名空间级」（决定 cluster-cache 的 `namespaced` 参数）。
 *
 * 优先级是**用原版逐页实测校正**出来的（2026-12-05，差异 E）：
 *
 *   ① CR 路由且拿到 CRD 的 spec.scope ⇒ 以 CRD 为准；
 *   ② `resource-name-to-kind`（集群 discovery 得来的 kind 真相）⇒ 直接采信；
 *   ③ 问过、集群里没有这个资源 ⇒ 按**路由形态**兜底（路径里带 namespace 段就是
 *      命名空间级，否则集群级）；
 *   ④ 还没问过 ⇒ 菜单 `auth.scopeType` 当乐观初值（首屏列集不闪）；
 *   ⑤ 都没有 ⇒ 看路由里有没有 namespace。
 *
 * ⚠️ 菜单 `scopeType` **不是**原版的真相源：原版 login-menu 里
 *    `/k8s/resource.k8s.io/podschedulingreadiness` 的 auth 也是
 *    `scopeType: namespace`，但列表请求发 `namespaced=false`（该资源在
 *    集群里不存在）。实测四例：pods→true、resourceclaims→true、
 *    resourceslices→false、podschedulingreadiness→false，只有「按集群真相 +
 *    缺失落 false」能同时解释。
 */
/**
 * 集群里查不到 kind 时**仍按命名空间级**处理的资源（`apiGroup/resource`）。
 *
 * 原版不是「一套通用页 + 规则」，而是**每资源一个页面组件**，列集写死在组件里
 * （原版产物里能直接看到 `/src/views/k8s/<group>/<resource>/index.vue` 一整批）。
 * 这几个资源在 43 集群里没有 CRD（两侧 `resource-name-to-kind` 都返回 400），
 * 原版仍渲染「名称空间」列；而 `resourceslices` / `podschedulingreadiness` 在同样情形下
 * 原版**不**渲染（2026-12-07 实测：namespaced=false、无该列）。
 * ⇒ 只能按原版逐资源登记，不能靠「缺失即集群级」的通用规则猜。
 */
const NAMESPACED_WHEN_KIND_UNKNOWN: ReadonlySet<string> = new Set([
  'gateway.networking.k8s.io/tcproutes',
  'gateway.networking.k8s.io/tlsroutes',
  'gateway.networking.k8s.io/udproutes',
  'resource.k8s.io/resourceclaims',
  'resource.k8s.io/resourceclaimtemplates',
  'snapshot.storage.k8s.io/volumesnapshots',
]);

export function resolveNamespaced(params: {
  /** CRD 的 spec.scope（仅 CR 路由有值）。 */
  crScope: '' | 'Cluster' | 'Namespaced';
  /** 是否 `/k8s/cr/...` 路由。 */
  isCrRoute: boolean;
  /** 集群 kind 真相里的 namespaced（未知 ⇒ null）。 */
  kindNamespaced: boolean | null;
  /** kind 是否已问过（区分「未知」与「集群里没有」）。 */
  kindSettled: boolean;
  /** 菜单节点的 auth.scopeType（可能没有）。 */
  menuScopeType?: string;
  /** `apiGroup/resource`（用于按资源登记的特例）。 */
  resourceKey?: string;
  /** 路由里显式带的名称空间。 */
  routeNamespace: string;
}): boolean {
  const {
    crScope,
    isCrRoute,
    kindNamespaced,
    kindSettled,
    menuScopeType,
    resourceKey,
    routeNamespace,
  } = params;
  if (isCrRoute && crScope) return crScope === 'Namespaced';
  if (kindNamespaced === true) return true;
  if (kindNamespaced === false) return false;
  // 问过但没有结果 = 集群里没有这个资源（或这次询问失败）。
  // 此时只剩路由形态可依：族 B 的路径自带 namespace 段 ⇒ 仍是命名空间级；
  // 族 A 的 `/k8s/<group>/<resource>` 没有 ⇒ 集群级（原版 podschedulingreadiness 同）。
  // 例外：原版对个别资源写死了「命名空间级」⇒ 见 NAMESPACED_WHEN_KIND_UNKNOWN。
  if (kindSettled) {
    if (resourceKey && NAMESPACED_WHEN_KIND_UNKNOWN.has(resourceKey))
      return true;
    return routeNamespace !== '';
  }
  if (menuScopeType === 'namespace') return true;
  if (menuScopeType === 'cluster') return false;
  return routeNamespace !== '';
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

/**
 * 创建页的原地 URL（对齐原版）：
 *   /k8s/{clusterId}/{apiGroup|api}/{version}[/namespaces/{ns}]/{resource}
 *
 * 原版「从表单创建」就落在列表路由原地，而不是独立创建页；这里把同一形态
 * 交给 create.vue 解析（resolveResourceContext 已覆盖族 B）。资源/集群缺失时
 * 返回 null，调用方回退到隐藏创建页。
 */
/**
 * 前端**已落地表单组件**的资源（与服务端 `canCreateFromForm` 的 45 项不是同一口径）。
 *
 *   · 五类工作负载 → WorkloadCreateForm
 *   · Service / ConfigMap / IngressClass → 各自专用表单
 * 其余资源「从表单创建」在后端仍标记可用，但本仓只有通用 YAML 创建页 ⇒
 * 调用方需回退到 YAML 创建弹窗，而不是跳到一个没有表单的页面。
 */
export const CREATE_FORM_RESOURCES: ReadonlySet<string> = new Set([
  'configmaps',
  'cronjobs',
  'daemonsets',
  'deployments',
  'ingressclasses',
  'jobs',
  'services',
  'statefulsets',
]);

/** 该资源是否已有前端创建表单（「从表单创建」必须落到真实表单）。 */
export function hasCreateForm(resource?: string): boolean {
  return CREATE_FORM_RESOURCES.has(String(resource ?? ''));
}

export function createFormPath(params: {
  apiGroup?: string;
  apiVersion?: string;
  clusterId?: string;
  namespace?: string;
  resource?: string;
}): null | string {
  const {
    apiGroup = '',
    apiVersion = 'v1',
    clusterId,
    namespace,
    resource,
  } = params;
  if (!clusterId || !resource) return null;
  const version = versionOnly(apiVersion || 'v1') || 'v1';
  const group = apiGroup || 'api';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s/${clusterId}/${group}/${version}${ns}/${resource}`;
}
