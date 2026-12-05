/**
 * 取数族 —— 原版同一套列表 UI 下挂了**两个**组件，行为不同。
 *
 * 2026-12-05 用 `kb-orig` 逐页实测 152 页（抓包判据：页面加载后是否发出列表请求），
 * 结论见 docs/comparison-2026-12-05/README.md §5.12：
 *
 *   - `kbCachedList`（缓存分页，`/cluster-cache?pageNum=…`）：**默认就查全部**，
 *     空范围也照常取数（pods 21 行、nodes 8 行、configmaps 21 行……）。
 *   - `k8sList`（直连，`/cluster-cache/direct?clusterId=…&limit=100`）：取数前先看
 *     `singleNodeClusterLevel`，**空范围直接返回空列表且不发请求**（0 行 + 页脚
 *     `0 items loaded`）；选中集群后才直连 apiserver（游标累加）。
 *
 * 本表 = 实测出属于 `kbCachedList` 的 31 个页面（其余页面按直连族处理：
 * 未登记的 CR/CRD 页在原版侧同样不发请求）。
 *
 * ⚠️ 键的形态是 `${apiGroup}/${resource}`，核心组 apiGroup 为空串（如 `/pods`）。
 */
export const CACHED_LIST_PAGES: ReadonlySet<string> = new Set([
  '/configmaps',
  '/events',
  '/nodes',
  '/persistentvolumeclaims',
  '/pods',
  '/secrets',
  '/serviceaccounts',
  '/services',
  'admissionregistration.k8s.io/mutatingwebhookconfigurations',
  'admissionregistration.k8s.io/validatingadmissionpolicies',
  'admissionregistration.k8s.io/validatingadmissionpolicybindings',
  'admissionregistration.k8s.io/validatingwebhookconfigurations',
  'apiextensions.k8s.io/customresourcedefinitions',
  'apps/daemonsets',
  'apps/deployments',
  'apps/statefulsets',
  'autoscaling/horizontalpodautoscalers',
  'batch/cronjobs',
  'batch/jobs',
  'discovery.k8s.io/endpointslices',
  'flowcontrol.apiserver.k8s.io/flowschemas',
  'flowcontrol.apiserver.k8s.io/prioritylevelconfigurations',
  'networking.k8s.io/ingresses',
  'networking.k8s.io/networkpolicies',
  'node.k8s.io/runtimeclasses',
  'rbac.authorization.k8s.io/rolebindings',
  'rbac.authorization.k8s.io/roles',
  'resource.k8s.io/podschedulingreadiness',
  'resource.k8s.io/resourceclaims',
  'resource.k8s.io/resourceclaimtemplates',
  'resource.k8s.io/resourceslices',
]);

/** 页面键（与实测清单同形）。 */
export function listPageKey(apiGroup: string, resource: string): string {
  return `${apiGroup ?? ''}/${resource ?? ''}`;
}

/**
 * 该页是否走**直连**族（原版 `k8sList`）。
 *
 * 判据用「白名单 + 默认直连」：实测清单里的 31 页走缓存，其余（含所有 CR 页与
 * 后续新增的 CRD 页）按原版的默认行为处理 —— 空范围不取数、选中后直连。
 */
export function isDirectListPage(apiGroup: string, resource: string): boolean {
  return !CACHED_LIST_PAGES.has(listPageKey(apiGroup, resource));
}
