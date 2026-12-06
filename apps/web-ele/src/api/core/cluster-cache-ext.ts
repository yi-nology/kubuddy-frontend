import { requestClient } from '#/api/request';

/**
 * 通用资源页支撑的 7 条 cluster-cache 端点（对照上游 KuBoard v4.3.7.1）。
 *
 * 上游真相源（后端）：
 *   - cn/kuboard/cluster/cache/ClusterCacheController.java（6 条 GET + 1 条 DELETE）
 *   - 复刻端实现：kubuddy-service/biz/service/cluster_cache2.go、biz/service/metrics_prometheus.go
 *   - 路由：kubuddy-service/router/cluster/cluster.go:54-66
 *
 * 上游真相源（前端消费点，原版 bundle）：
 *   - kind-to-resource-name    ← RestartWorkload-Bdara1kF.js
 *   - resource-name-to-kind    ← create-BD50iNa1.js / k8sList-BThXqX87.js
 *   - crd-printer-columns      ← index-DYdIBwaa.js（CRD 资源列表页）
 *   - check-resource-available ← create-BD50iNa1.js / IngressControllerInstallHint-BCzmtCz-.js
 *                                / index-DDJmL92w.js
 *   - list-ingress-controllers ← IngressClassControllerSelect-CgkNivmH.js
 *   - request-on-nodes         ← NodePoolView-BxEBqzC6.js
 *   - DELETE cluster-cache     ← index-DDJmL92w.js（缓存里已删除对象的清缓存动作）
 *
 * ⚠️ 响应信封差异：前 6 条里只有 **check-resource-available 是裸对象**
 *    （cluster_cache2.go:391 注释「原版返回的是裸 KuboardAvailabilityResponse，
 *    不走 KuboardResponse 信封」）；其余都走 {code,data} 信封 ⇒ 已被
 *    requestClient 的响应拦截器拆成 data 本身。
 */

const BASE = '/api/cluster.kuboard.cn/v4/cluster-cache';

/** Kind ↔ resource 映射结果（cluster_cache2.go:749 kindInfoPayload 的 5 个字段）。 */
export interface ClusterKindInfo {
  /** API 组（core 组是空串）。 */
  apiGroup: string;
  /** 首选版本（'v1' / 'v1beta1' …）。 */
  apiVersion: string;
  /** 驼峰 Kind（'Deployment'）。 */
  kind: string;
  /** 是否命名空间级。 */
  namespaced: boolean;
  /** 复数资源名（'deployments'）。 */
  resource: string;
}

/**
 * Kind ⇒ 复数 resource（kind-to-resource-name）。
 *
 * 上游用法（RestartWorkload-Bdara1kF.js）：拿对象自身的 apiVersion + kind
 * 换成 PATCH 要用的 resource 名。复刻端 backend 的 /restart-workload 也是用
 * 复数 resource 拼 apiserver URL（biz/service/cd.go:735
 * `/apis/apps/v1/namespaces/{ns}/{kind}/{name}`）⇒ 解析结果可直接当 kind 传。
 */
export function mapKindToResourceName(params: {
  apiVersion: string;
  clusterId: string;
  kind: string;
}) {
  return requestClient.get<ClusterKindInfo>(`${BASE}/kind-to-resource-name`, {
    params,
  });
}

/**
 * 复数 resource ⇒ Kind / 首选 apiVersion / namespaced（resource-name-to-kind）。
 *
 * 上游用法（k8sList-BThXqX87.js）：列表页拿它取 **preferredVersion** 与
 * namespaced，结果按 `${cluster}|${apiGroup}|${resource}` 缓存在 Map 里
 * （无失效、按集群隔离 —— 见 helpers.ts 的 resolveKindInfo）。
 */
export function mapResourceNameToKind(params: {
  apiGroup: string;
  clusterId: string;
  resource: string;
}) {
  return requestClient.get<ClusterKindInfo>(`${BASE}/resource-name-to-kind`, {
    params,
  });
}

/**
 * CRD 的 additionalPrinterColumns ⇒ 列表额外列（crd-printer-columns）。
 *
 * 对应 model/cluster/cluster.go:655 的 CrdPrinterColumnItem。
 * `apiGroup` / `resource` 必填（handler 的 RequiredParameter 判定），
 * `apiVersion` / `clusterId` 可选。
 */
export interface CrdPrinterColumn {
  /** 列说明（列头 tooltip）。 */
  description: string;
  /** 单元格值的处理方式（'integer' / 'number' / 'boolean' / 'date' / 'string' …）。 */
  format?: string;
  /** JSONPath（形如 `.spec.replicas`）。 */
  jsonPath: string;
  /** 列头文案。 */
  name: string;
  /** > 0 表示只在「完整列」模式下显示。 */
  priority?: number;
  /** 'date' ⇒ 按时间渲染；'integer' / 'number' / 'boolean' ⇒ 原样字符串。 */
  type: string;
}

export function crdPrinterColumns(params: {
  apiGroup: string;
  apiVersion?: string;
  clusterId?: string;
  resource: string;
}) {
  return requestClient.get<CrdPrinterColumn[]>(`${BASE}/crd-printer-columns`, {
    params,
  });
}

/**
 * 资源不可用时的安装提示（cluster_cache2.go:522 availabilityHintPayload）。
 *
 * ⚠️ 空串字段不出现（上游 Jackson NON_NULL 省略）⇒ 除 resourceKey /
 * componentName 外都可能是 undefined。
 */
export interface ResourceAvailabilityHint {
  /** 组件中文名（如「Traefik」）。 */
  componentName: string;
  /** 组件说明。 */
  description?: string;
  /** 组件主页。 */
  homepage?: string;
  /** 一键安装命令。 */
  installCommand?: string;
  /** 安装文档地址。 */
  installDocUrl?: string;
  /** 资源键（'networking.k8s.io/ingressclasses/traefik'）。 */
  resourceKey: string;
}

/** 资源可用性检查结果（**裸对象**，不带 code 信封）。 */
export interface ResourceAvailability {
  /** 是否可用（apiserver 里能发现该资源 ⇒ true）。 */
  available: boolean;
  /** 不可用时的安装提示；可用时不存在。 */
  hint?: null | ResourceAvailabilityHint;
  /** 不可用原因：'API_GROUP_NOT_FOUND' / 'RESOURCE_NOT_FOUND'。 */
  reason?: string;
  /** 服务端时间戳。 */
  timestamp?: string;
}

/**
 * 检查某集群是否可创建该资源（check-resource-available）。
 *
 * 上游用法：
 *   - create-BD50iNa1.js：新建对话框先查，`!available` ⇒ 弹安装提示并 **return**
 *     （即不可用时不允许继续新建）；
 *   - IngressControllerInstallHint-BCzmtCz-.js：`resource='ingressclasses/{controllerName}'`
 *     传的是**带实例名的资源键**，后端据此反查该控制器是否已部署
 *     （cluster_cache2.go:411 checkIngressControllerAvailable）；
 *   - index-DDJmL92w.js：列表里逐集群检查，异常时**默认 available:true**（不能误报不可用）。
 */
export function checkResourceAvailable(params: {
  apiGroup: string;
  clusterId: string;
  resource: string;
}) {
  return requestClient.get<ResourceAvailability>(
    `${BASE}/check-resource-available`,
    { params },
  );
}

/** Ingress 控制器选项（IngressControllerOption，静态清单）。 */
export interface IngressControllerOption {
  /** 可用性反查规则（kinds / namePatterns / matchThreshold）。 */
  availableCheck?: {
    kinds?: string[];
    matchThreshold?: number;
    namePatterns?: string[];
  };
  /** 控制器标识，写进 IngressClass.spec.controller。 */
  controllerName: string;
  /** 显示名。 */
  displayName: string;
  /** 一键安装命令。 */
  installCommand?: string;
  /** 安装文档地址。 */
  installDocUrl?: string;
}

/**
 * 内置 Ingress 控制器清单（list-ingress-controllers）。
 *
 * 上游用法（IngressClassControllerSelect-CgkNivmH.js）：挂载即取，
 * 映射成 `{label: displayName || controllerName, value: controllerName}`，
 * el-select 开 `filterable` + `allow-create` + `default-first-option`
 * ⇒ 既能选内置控制器，也能手输自定义名字。
 */
export function listIngressControllers() {
  return requestClient.get<{ controllers: IngressControllerOption[] }>(
    `${BASE}/list-ingress-controllers`,
  );
}

/** 单节点已分配 requests（NodeRequestOnNode）。 */
export interface NodeRequestOnNode {
  /** 已分配 CPU（milli）。 */
  cpuRequestMilli: number;
  /** 已分配内存（字节）。 */
  memoryRequestByte: number;
  /** 节点名。 */
  nodeName: string;
  /** 该节点上的 Pod 数。 */
  podCount: number;
}

/**
 * 逐节点汇总的 requests（request-on-nodes）。
 *
 * 上游用法（NodePoolView-BxEBqzC6.js）：节点池视图按节点取
 * `cpuRequestMilli / memoryRequestByte / podCount`，与 metrics-server 的
 * **实际用量**合并在同一张节点卡片里；结果按集群缓存 `{fetchedAt, data}`。
 *
 * 复刻端落点：NodeSummaryBar 的 requests KPI 区（与 node-summary 的
 * allocatable 相除得「已分配占比」）。
 */
export function requestOnNodes(params: {
  clusterId: string;
  nodeName?: string;
}) {
  return requestClient.get<NodeRequestOnNode[]>(`${BASE}/request-on-nodes`, {
    params,
  });
}

/**
 * 硬删除缓存项（DELETE .../cluster-cache/cluster-cache?ids=…），返回删除行数。
 *
 * 上游用法（index-DDJmL92w.js）：列表行的 `deleteTime == null` ⇒ 走 K8s 对象删除；
 * **有 deleteTime**（缓存里已被 K8s 删掉的对象）⇒ 走这条清缓存，否则会在
 * apiserver 上得到一个 404。
 *
 * `ids` 是 Spring 的 List<String> ⇒ 用**重复参数**序列化（与 api/core/search.ts
 * 的数组口径一致；axios 默认的 `ids[]=` 形态后端不认）。
 */
export function deleteClusterCacheItems(ids: string[]) {
  const sp = new URLSearchParams();
  for (const id of ids) sp.append('ids', id);
  return requestClient.delete<number>(`${BASE}/cluster-cache?${sp.toString()}`);
}
