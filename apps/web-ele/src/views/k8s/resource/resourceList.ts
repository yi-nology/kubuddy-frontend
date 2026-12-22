import type { ScopeMode } from './scope';

import { listK8sObjectDirectly } from '#/api/core/cluster';

import { toRow } from './columns';
import { resourceTarget } from './resourceTarget';
import { firstScopeOf, normalizeScopes } from './scope';

export function activeListScope(input: {
  clusterId: string;
  mode: ScopeMode;
  namespace: string;
  namespaced: boolean;
  scopes: string[];
}) {
  const { clusterId, mode, namespace, namespaced, scopes } = input;
  const selected =
    mode === 'search'
      ? { clusterId, namespace }
      : firstScopeOf(scopes, namespaced);
  return {
    clusterId: selected.clusterId.trim(),
    namespace:
      namespaced && selected.namespace !== '*' ? selected.namespace.trim() : '',
    // 直连只能表达一个目标，不能将跨集群查询悄悄收窄到第一个集群。
    onlyOne:
      Boolean(selected.clusterId) &&
      (mode === 'search' || normalizeScopes(scopes).length === 1),
  };
}

export interface ListSource {
  apiVersion: string;
  clusterNameOf: (id: string) => string;
  namespaced: boolean;
  resource: string;
}

export interface DirectQuery extends ListSource {
  clusterId: string;
  name?: string;
  namespace?: string;
}

export function listRow(
  item: any,
  source: ListSource,
  directClusterId?: string,
) {
  // 原生 ConfigMap、Secret 的 data 属于对象本身，不能当成平台信封解包。
  const object = item?.metadata ? item : (item?.data ?? item);
  // 跨集群缓存查询必须依赖每一行返回的 ID。仅单目标直连知道确定的请求来源。
  const id = item?.clusterId ?? directClusterId;
  const clusterId = typeof id === 'string' ? id.trim() : '';
  if (directClusterId && clusterId !== directClusterId)
    throw new Error('返回对象与请求的集群不一致');
  const clusterName = item?.clusterName || source.clusterNameOf(clusterId);
  return {
    ...toRow(object, clusterName),
    __cacheId: item?.id ?? '',
    __clusterId: clusterId,
    __target: resourceTarget({ ...source, clusterId, clusterName }, object),
    deleteTime: item?.deleteTime ?? '',
  };
}

// 后续页复用首屏参数，不能把 A 的游标用于 B，也不能丢失首屏的名称过滤。
export async function readDirectPage(
  query: DirectQuery,
  continueToken?: string,
) {
  const { apiVersion, clusterId, name, namespace, resource } = query;
  if (!clusterId) throw new Error('请选择集群');
  const result = await listK8sObjectDirectly({
    apiVersion,
    clusterId,
    continueToken,
    limit: 100,
    name,
    namespace: namespace || undefined,
    resource,
  });
  return {
    rows: (result?.list ?? []).map((item) => listRow(item, query, clusterId)),
    token: result?.continueToken || null,
  };
}
