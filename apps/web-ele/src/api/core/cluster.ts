import { requestClient } from '#/api/request';

/** 集群（对应 KuboardCluster）。 */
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

/** 分页信封（对应 KuboardPage）。 */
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
  uid?: string;
}) {
  return requestClient.get<Page<Cluster>>(
    '/api/cluster.kuboard.cn/v4/cluster',
    {
      params,
    },
  );
}

/** 集群详情（路径参数做 URL 编码，对齐原版 api 层）。 */
export function getCluster(uid: string) {
  return requestClient.get<Cluster>(
    `/api/cluster.kuboard.cn/v4/cluster/${encodeURIComponent(uid)}`,
  );
}

/** 集群缓存里的对象列表（ClusterCacheController.listK8sObjectInCache）。 */
export function listClusterCache(params: Record<string, any>) {
  return requestClient.get<Page<any>>(
    '/api/cluster.kuboard.cn/v4/cluster-cache',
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
  }>('/api/cluster.kuboard.cn/v4/cluster-cache/direct', { params });
}

/** 缓存资源清单。 */
export function listCachedResources() {
  return requestClient.get<
    {
      apiGroup: string;
      resource: string;
      syncType: string;
    }[]
  >('/api/cluster.kuboard.cn/v4/cluster-cache/cache-resources');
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

export function selectCluster() {
  return requestClient.get<SelectClusterItem[]>(
    '/api/cluster.kuboard.cn/v4/cluster-cache/select-cluster',
  );
}

/** 首页：缓存资源的健康状态（按 apiGroup + resource 查各集群缓存状态）。 */
export function getCacheStatus(params: { apiGroup: string; resource: string }) {
  return requestClient.get<{
    items?: Array<{ clusterId?: string; healthStatus?: string }>;
  }>('/api/cluster.kuboard.cn/v4/cluster-cache/cache-status', { params });
}

/** 首页：资源对象计数（一次取全，避免逐类型查列表）。 */
export function getCacheDataCount(params: { clusterId: string }) {
  return requestClient.get<
    Array<{ apiGroup?: string; count?: number; resource?: string }>
  >('/api/cluster.kuboard.cn/v4/cluster-cache/cache-data-count', { params });
}

/** 首页：节点 Pod 分布。 */
export function getPodCountOnNodes(params: { clusterId: string }) {
  return requestClient.get<Array<{ count?: number; nodeName?: string }>>(
    '/api/cluster.kuboard.cn/v4/cluster-cache/pod-count-on-nodes',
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
    '/api/cluster.kuboard.cn/v4/cluster-cache/cluster-namespace-tree',
    { params },
  );
}
