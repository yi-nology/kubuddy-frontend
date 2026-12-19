import { requestClient } from '#/api/request';

/**
 * 全局搜索：跨资源类型按名称检索 K8s 对象，结果按 Kind 分组。
 *
 * 上游真相源：
 *   - cn/kuboard/cluster/cache/ClusterCacheController.java:323-339（端点与参数）
 *   - cn/kuboard/cluster/cache/model/KuboardSearchResult.java
 *     （groups / searchedTypes / truncated / tookMs）
 *   - cn/kuboard/cluster/cache/model/SearchGroup.java
 *     （apiGroup / resource / kind / namespaced / total / hits）
 *   - cn/kuboard/cluster/cache/model/SearchHit.java
 *     （clusterId / clusterName / apiGroup / resource / kind / apiVersion /
 *       namespaced / namespace / name / uid / healthValue / createTime）
 *
 * ⚠️ **数组参数必须用重复参数形式**（?apiGroups=apps&apiGroups=batch），
 *    不能用 axios 默认的 ?apiGroups[]=apps：
 *    - Spring 的 @RequestParam List<String> 两种都认；
 *    - hertz 的 query 绑定按参数名精确取（PeekMulti），只认 **key=v** 的重复形式
 *      ⇒ 用 "key[]=v" 会绑成空列表（静默少筛，不报错）。
 *    重复参数是两边语义交集 ⇒ 这里手动拼 URL，不走 axios 的 params 序列化。
 */

/** 搜索命中项（对应上游 SearchHit）。 */
export interface SearchHit {
  apiGroup?: string;
  apiVersion?: string;
  clusterId?: string;
  clusterName?: string;
  createTime?: string;
  healthValue?: number;
  kind?: string;
  name?: string;
  namespaced?: boolean;
  namespace?: string;
  resource?: string;
  uid?: string;
}

/** 搜索结果分组（对应上游 SearchGroup）。 */
export interface SearchGroup {
  apiGroup?: string;
  hits?: SearchHit[];
  kind?: string;
  namespaced?: boolean;
  resource?: string;
  total?: number;
}

/** 全局搜索结果（对应上游 KuboardSearchResult）。 */
export interface SearchResult {
  groups?: SearchGroup[];
  searchedTypes?: number;
  tookMs?: number;
  truncated?: boolean;
}

/** 全局搜索入参（对应上游端点的 7 个 query 参数）。 */
export interface SearchParams {
  /** 名称关键词（按名称包含匹配），长度 1~128，服务端 trim。 */
  keyword: string;
  /** 集群 id 列表；不传 = 当前用户有权的全部 ready 集群。 */
  clusterIds?: string[];
  /** 集群/命名空间 csv，形如 c1/ns1,c1/ns2。 */
  clusterIdNamespaces?: string[];
  /** apiGroup 列表（空串 = core 组）。 */
  apiGroups?: string[];
  /** 资源类型列表，key 形如 apps/deployments 或 /pods。 */
  resources?: string[];
  /** 每个 Kind 的返回条数（1-20），默认 5。 */
  limit?: number;
  /** 全局返回条数上限（1-100），默认 30。 */
  globalLimit?: number;
}

/** 拼搜索查询串（数组走重复参数，见文件头说明）。 */
function buildSearchQuery(params: SearchParams): string {
  const sp = new URLSearchParams();
  sp.append('keyword', params.keyword);
  const appendAll = (key: string, values?: string[]) => {
    values?.forEach((v) => sp.append(key, v));
  };
  appendAll('clusterIds', params.clusterIds);
  appendAll('clusterIdNamespaces', params.clusterIdNamespaces);
  appendAll('apiGroups', params.apiGroups);
  appendAll('resources', params.resources);
  if (params.limit !== undefined) sp.append('limit', String(params.limit));
  if (params.globalLimit !== undefined) {
    sp.append('globalLimit', String(params.globalLimit));
  }
  return sp.toString();
}

/** 发起全局搜索。 */
export function searchK8sObjects(params: SearchParams) {
  const query = buildSearchQuery(params);
  return requestClient.get<SearchResult>(
    `/api/cluster.kuboard.cn/v4/cluster-cache/search?${query}`,
  );
}

/** 可搜索资源类型项（对应上游 SearchableTypeItem）。 */
export interface SearchableTypeClusterState {
  clusterId?: string;
  clusterName?: string;
  state?: string;
}

export interface SearchableTypeItem {
  apiGroup?: string;
  resource?: string;
  syncType?: string;
  clusters?: SearchableTypeClusterState[];
}

/** 可搜索资源类型清单（GET .../cluster-cache/searchable-types）。 */
export function listSearchableTypes(clusterIds?: string[]) {
  const sp = new URLSearchParams();
  (clusterIds ?? []).forEach((id) => sp.append('clusterIds', id));
  const qs = sp.toString();
  return requestClient.get<SearchableTypeItem[]>(
    `/api/cluster.kubuddy.cn/v4/cluster-cache/searchable-types${qs ? `?${qs}` : ''}`,
  );
}
