import { requestClient } from '#/api/request';

/** 集群（对应 KubuddyCluster）。 */
export interface Cluster {
  metadata?: {
    createTime?: string;
    name?: string;
    uid?: string;
    updateTime?: string;
  };
  spec?: {
    apiServerSkipVerifyHostname?: boolean;
    apiServerUrl?: string;
    description?: string;
    importType?: string;
    proxyUrl?: string;
    timeZone?: string;
  };
  status?: {
    healthStatusReason?: string;
    importStatus?: string;
    status?: string;
  };
}

/** 分页信封（对应 KubuddyPage）。 */
export interface Page<T> {
  list: T[];
  pageNum: number;
  pageSize: number;
  total: number;
}

/**
 * 兼容两种信封形态取 list：
 *   - requestClient 已解包 ⇒ { list, pageNum, ... }
 *   - 未解包 ⇒ { data: { list, ... } }
 */
export function unwrapList(res: any): any[] {
  const l = res?.list ?? res?.data?.list;
  return Array.isArray(l) ? l : [];
}

/** 列出集群。 */
export function listClusters(params: {
  healthStatus?: string;
  importStatus?: string;
  importType?: string;
  name?: string;
  pageNum?: number;
  pageSize?: number;
  /** 服务端排序（ISSUE-138）：原版抓包 sortBy=name|k8sVersion|importStatus|healthStatus|createTime。 */
  sortBy?: string;
  sortOrder?: '' | 'asc' | 'desc';
  uid?: string;
}) {
  return requestClient.get<Page<Cluster>>(
    '/api/cluster.kubuddy.cn/v4/cluster',
    {
      params,
    },
  );
}

/** 集群详情（路径参数做 URL 编码，对齐原版 api 层）。 */
export function getCluster(uid: string) {
  return requestClient.get<Cluster>(
    `/api/cluster.kubuddy.cn/v4/cluster/${encodeURIComponent(uid)}`,
  );
}

/** 集群缓存里的对象列表（ClusterCacheController.listK8sObjectInCache）。 */
export function listClusterCache(params: Record<string, any>) {
  return requestClient.get<Page<any>>(
    '/api/cluster.kubuddy.cn/v4/cluster-cache',
    {
      params,
    },
  );
}

/** 直连集群取对象（不经缓存）。 */
export function listK8sObjectDirectly(params: {
  apiVersion: string;
  clusterId: string;
  continueToken?: string;
  limit?: number;
  name?: string;
  namespace?: string;
  ownerUid?: string;
  resource: string;
}) {
  return requestClient.get<{
    continueToken?: string;
    limit?: number;
    list: any[];
  }>('/api/cluster.kubuddy.cn/v4/cluster-cache/direct', { params });
}

/** 缓存资源清单。 */
export function listCachedResources() {
  return requestClient.get<
    {
      apiGroup: string;
      resource: string;
      syncType: string;
    }[]
  >('/api/cluster.kubuddy.cn/v4/cluster-cache/cache-resources');
}

/**
 * 首页：可访问集群（ClusterCacheController.selectCluster）。
 *
 * 返回项含 id（= 集群 uid）/ name / version / timeZone —— 原版首页的
 * 集群卡片就是用这三项渲染（name + version + 健康徽标）。
 */
export interface SelectClusterItem {
  id?: string;
  name?: string;
  timeZone?: string;
  version?: string;
}

export function selectCluster(options?: {
  /** 连「导入中 / 导入失败」一起返回（原版 includeAllImportStatus）。 */
  includeAllImportStatus?: boolean;
  /** 只返回 cache_health_status=ready 的集群（原版 KbSelectCluster 的 readyStatusOnly）。 */
  readyStatusOnly?: boolean;
}) {
  return requestClient.get<SelectClusterItem[]>(
    '/api/cluster.kubuddy.cn/v4/cluster-cache/select-cluster',
    { params: options },
  );
}

/**
 * 名称空间选择器（ClusterCacheController.selectNamespace）。
 *
 * 上游 `KbSelectNamespace` 的取数口（`index-8E-ewyVQ.js` 的 selectNamespace）⇒
 * 权限相关对话框（用户组-角色绑定的作用域）用它，而不是 k8s 直连。
 * 语义（`biz/service/cluster_cache.go:231`）：读 `kb_cluster_sync_data` 里
 * `k8s_api_group='' AND k8s_resource_name='namespaces'` 的行、按名字升序去重；
 * `authApiGroup` 与 `authVerb` **同时在场**才按名称空间作用域做授权过滤。
 */
export interface SelectNamespaceItem {
  name?: string;
}

export function selectNamespace(params: {
  authApiGroup?: string;
  authResource?: string;
  authVerb?: string;
  clusterId: string;
}) {
  return requestClient.get<SelectNamespaceItem[]>(
    '/api/cluster.kubuddy.cn/v4/cluster-cache/select-namespace',
    { params },
  );
}

/** 首页：缓存资源的健康状态（按 apiGroup + resource 查各集群缓存状态）。 */
export function getCacheStatus(params: { apiGroup: string; resource: string }) {
  return requestClient.get<{
    items?: Array<{ clusterId?: string; healthStatus?: string }>;
  }>('/api/cluster.kubuddy.cn/v4/cluster-cache/cache-status', { params });
}

/** 首页：资源对象计数（一次取全，避免逐类型查列表）。 */
export function getCacheDataCount(params: { clusterId: string }) {
  return requestClient.get<
    Array<{ apiGroup?: string; count?: number; resource?: string }>
  >('/api/cluster.kubuddy.cn/v4/cluster-cache/cache-data-count', { params });
}

/** 首页：节点 Pod 分布。 */
export function getPodCountOnNodes(params: { clusterId: string }) {
  return requestClient.get<Array<{ count?: number; nodeName?: string }>>(
    '/api/cluster.kubuddy.cn/v4/cluster-cache/pod-count-on-nodes',
    { params },
  );
}

/** 集群命名空间树。 */
export function getClusterNamespaceTree(params: {
  apiGroupName: string;
  namespaced: boolean;
  resource: string;
}) {
  return requestClient.get<any>(
    '/api/cluster.kubuddy.cn/v4/cluster-cache/cluster-namespace-tree',
    { params },
  );
}

/* ------------------------------------------------------------------ *
 * 集群证书（对齐上游 Kuboard v4.3.7.1 ClusterCertificateService）
 *
 * 上游语义（重要，前端必须照做）：
 *  - 快照**不是实时的**：GET 返回的是「最近一次采集的快照」，快照过期
 *    （> 6h）时会**异步**触发一次后台采集，本次仍返回旧快照 ⇒
 *    refreshing=true 时列表可能为空 ⇒ 前端要轮询重读，不能当错误处理。
 *  - POST .../certificates/refresh 同样**不阻塞**：立即返回当前快照并置
 *    refreshing=true，采集完成后再次读取即可。
 * ------------------------------------------------------------------ */

/** 证书条目（对应 KuboardClusterCertificate）。 */
export interface ClusterCertificate {
  /** 是否 CA 证书。 */
  ca?: boolean;
  /** 剩余天数（负数 = 已过期天数）。 */
  daysRemaining?: number;
  /** 签发者。 */
  issuer?: string;
  /** 证书条目键（apiserver-serving / kuboard-client / cluster-ca …）。 */
  key?: string;
  /** 附加说明。 */
  message?: string;
  /** 到期时间。 */
  notAfter?: string;
  /** 生效时间。 */
  notBefore?: string;
  /** 作用域（apiserver / kuboard-client / access-token / ca）。 */
  scope?: string;
  /** 采集来源。 */
  source?: string;
  /** 状态：valid / expiring / expired / not-yet-valid / unknown。 */
  status?: string;
  /** 主体。 */
  subject?: string;
}

/** 采集告警（对应 KuboardClusterCertificateWarning）。 */
export interface ClusterCertificateWarning {
  /** 告警码（kubeconfig-cert-parse-failed / apiserver-cert-probe-failed …）。 */
  code?: string;
  /** 告警详情。 */
  detail?: string;
}

/** 证书快照（对应 KuboardClusterCertificateReport）。 */
export interface ClusterCertificateReport {
  /** 集群 id。 */
  clusterId?: string;
  /** 集群名。 */
  clusterName?: string;
  /** 采集时间。 */
  collectedAt?: string;
  /** 导入方式。 */
  importType?: string;
  /** 证书条目。 */
  items?: ClusterCertificate[];
  /** 是否正在后台采集。 */
  refreshing?: boolean;
  /** 快照是否已过期（> 6h）。 */
  stale?: boolean;
  /** 采集告警。 */
  warnings?: ClusterCertificateWarning[];
}

/** 集群证书快照（GET .../cluster/{uid}/certificates）。 */
export function getClusterCertificates(uid: string) {
  return requestClient.get<ClusterCertificateReport>(
    `/api/cluster.kuboard.cn/v4/cluster/${encodeURIComponent(uid)}/certificates`,
  );
}

/** 触发证书重新采集（POST .../cluster/{uid}/certificates/refresh）。 */
export function refreshClusterCertificates(uid: string) {
  return requestClient.post<ClusterCertificateReport>(
    `/api/cluster.kuboard.cn/v4/cluster/${encodeURIComponent(uid)}/certificates/refresh`,
  );
}

/* ------------------------------------------------------------------ *
 * 节点汇总 / 标签键补全（对齐上游 v4.3.7.1 cluster-cache 增量端点）
 * ------------------------------------------------------------------ */

/** 节点汇总计数（对应 KubuddyNodeSummaryTotals）。 */
export interface NodeSummaryTotals {
  /** 可分配 CPU（milli）。 */
  allocatableCpuMilli?: number;
  /** 可分配内存（字节）。 */
  allocatableMemoryByte?: number;
  /** 可分配 Pod 数。 */
  allocatablePods?: number;
  /** 已封禁（cordon）节点数。 */
  cordonedCount?: number;
  /** 节点总数。 */
  nodeCount?: number;
  /** Ready 节点数。 */
  readyCount?: number;
}

/** 节点精简投影（对应 KubuddyNodeSlim）。 */
export interface NodeSlim {
  allocatableCpuMilli?: number;
  allocatableMemoryByte?: number;
  allocatablePods?: number;
  cordoned?: boolean;
  creationTimestamp?: string;
  deletionTimestamp?: string;
  instanceType?: string;
  internalIp?: string;
  name?: string;
  poolId?: string;
  poolName?: string;
  ready?: boolean;
  roleLabels?: Record<string, string>;
  taints?: Array<Record<string, string>>;
  unschedulable?: boolean;
}

/** 节点汇总（对应 KubuddyNodeSummary）。 */
export interface NodeSummary {
  /** 是否命中缓存（false = 集群缓存未就绪，汇总为 0）。 */
  cached?: boolean;
  /** 节点池分组 id。 */
  nodePoolGroupId?: string;
  /** 节点池分组名。 */
  nodePoolGroupName?: string;
  /** 节点精简列表（includeNodes=true 时才有）。 */
  nodes?: NodeSlim[];
  /** 汇总计数。 */
  summary?: NodeSummaryTotals;
}

/** 节点汇总（GET .../cluster-cache/node-summary）。 */
export function getNodeSummary(params: {
  clusterId: string;
  includeNodes?: boolean;
}) {
  return requestClient.get<NodeSummary>(
    '/api/cluster.kuboard.cn/v4/cluster-cache/node-summary',
    { params },
  );
}

/** 标签键补全（GET .../cluster-cache/label-keys）。 */
export function getLabelKeys(params: {
  apiGroup?: string;
  clusterIds?: string[];
  limit?: number;
  namespaced?: boolean;
  prefix?: string;
  resource?: string;
}) {
  return requestClient.get<{ keys?: string[] }>(
    '/api/cluster.kuboard.cn/v4/cluster-cache/label-keys',
    { params },
  );
}

/** 重启集群全量同步（POST .../cluster/{uid}/restart-full-sync）。 */
export function restartFullSync(uid: string) {
  return requestClient.post<any>(
    `/api/cluster.kuboard.cn/v4/cluster/${encodeURIComponent(uid)}/restart-full-sync`,
  );
}
