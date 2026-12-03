/**
 * 范围（scope）模型 —— 对齐上游 `kbCachedList-D2Uy69XJ.js` + `ScopeBar-D57nVFxt.js`。
 *
 * 上游把「查哪些对象」收敛成一个字符串列表 `clusterIdNamespaces`：
 *   - `{clusterId}/*`  ⇒ 整个集群（后端 CutSuffix 后按 cluster_id IN 过滤，
 *     biz/service/cluster_cache_list.go:102-118）；
 *   - `{clusterId}/{namespace}` ⇒ 具体名称空间（按 cluster_id_and_k8s_namespace IN）。
 * 不传该参数 = 跨全部授权集群（多范围的默认态）。
 *
 * ⚠️ 43 实测（2026-12-03）：参数既可重复键，也可逗号串——后端
 *    `decodeClusterIDNamespaces` 逐项再按 ',' 切分；实测
 *    `clusterIdNamespaces=cid/default,cid/kube-system` 与重复键返回同一 total（2），
 *    单名称空间返回 0 ⇒ 逗号串确实被切分。这里统一用逗号串，避免 axios 数组
 *    序列化成 `k[]=` 形态（hertz 不认）。
 */

/** 范围模式：tree = 多范围（多选集群/名称空间），search = 单范围。 */
export type ScopeMode = 'search' | 'tree';

/** 一个查询范围。 */
export interface ScopeItem {
  clusterId: string;
  /** 空串 = 整个集群（序列化成 `{clusterId}/*`）。 */
  namespace: string;
}

/** 范围 ⇒ 规范字符串（`cid/*` / `cid/ns`）。 */
export function scopeKeyOf(item: ScopeItem): string {
  return `${item.clusterId}/${item.namespace || '*'}`;
}

/** 规范字符串 ⇒ 范围。 */
export function parseScopeKey(key: string): ScopeItem {
  const idx = key.indexOf('/');
  if (idx === -1) return { clusterId: key, namespace: '' };
  const ns = key.slice(idx + 1);
  return { clusterId: key.slice(0, idx), namespace: ns === '*' ? '' : ns };
}

/** 范围的人类可读文案（树节点 / 提示用）。 */
export function scopeLabelOf(
  key: string,
  clusterNameOf: (cid: string) => string,
): string {
  const item = parseScopeKey(key);
  const cluster = clusterNameOf(item.clusterId);
  return item.namespace ? `${cluster}/${item.namespace}` : cluster;
}

/**
 * 构造缓存列表请求的范围参数（对齐上游 `We()` + `W()`）。
 *
 * 单范围：选了名称空间 ⇒ `clusterIdNamespaces=cid/ns`；选「全部」⇒ `clusterId=cid`。
 * 多范围：`clusterIdNamespaces=cid/*,cid/ns`；一项都没选 ⇒ 不带范围（全部集群）。
 */
export function buildScopeQuery(params: {
  clusterId: string;
  mode: ScopeMode;
  namespace: string;
  scopes: string[];
}): Record<string, string> {
  const { clusterId, mode, namespace, scopes } = params;
  if (mode === 'search') {
    if (!clusterId) return {};
    if (!namespace || namespace === '*') return { clusterId };
    return { clusterIdNamespaces: `${clusterId}/${namespace}` };
  }
  if (scopes.length === 0) return {};
  return { clusterIdNamespaces: scopes.join(',') };
}

/** 分组视图的一行（集群维度）。 */
export interface ClusterGroupRow {
  cachedCount: number;
  clusterId: string;
  clusterName: string;
  /** 最近一次增量同步结束时间（ISO）。 */
  latestUpdate: string;
  status: string;
  statusTone: 'error' | 'ok' | 'unknown' | 'warn';
}

/** `cache-status` 的条目（只取用得到的字段）。 */
export interface CacheStatusItem {
  clusterId?: string;
  clusterName?: string;
  fullSyncEndTime?: string;
  fullSyncStatus?: string;
  healthStatus?: string;
  incrementalSyncEndTime?: string;
  incrementalSyncStatus?: string;
  objectCount?: number;
}

/** 同步状态 ⇒ 中文文案 + 语气（对齐首页的同步口径）。 */
export function cacheStatusOf(item?: CacheStatusItem): {
  status: string;
  statusTone: ClusterGroupRow['statusTone'];
} {
  if (!item) return { status: '未知', statusTone: 'unknown' };
  if (
    item.healthStatus === 'error' ||
    item.fullSyncStatus === 'failed' ||
    item.incrementalSyncStatus === 'failed'
  ) {
    return { status: '同步失败', statusTone: 'error' };
  }
  if (item.fullSyncStatus === 'processing') {
    return { status: '同步中', statusTone: 'warn' };
  }
  if (item.healthStatus && item.healthStatus !== 'ready') {
    return { status: '异常', statusTone: 'warn' };
  }
  return { status: '正常', statusTone: 'ok' };
}

/** ISO 时间 ⇒ `YYYY-MM-DD HH:mm:ss`（空值给空串，不猜）。 */
export function formatTime(value?: string): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 按集群聚合当前行 ⇒ 分组视图。
 *
 * 计数直接用**实际拉到的行数**（不做估算）；最近更新取该集群 `cache-status` 的
 * 增量同步结束时间，缺失时回落到全量同步结束时间——都不存在就留空，
 * 不拿对象的创建时间冒充「更新」时间。
 */
export function groupRowsByCluster(params: {
  rows: Array<Record<string, any>>;
  statusItems: CacheStatusItem[];
  clusterNameOf: (cid: string) => string;
}): ClusterGroupRow[] {
  const { rows, statusItems, clusterNameOf } = params;
  const counts = new Map<string, number>();
  for (const row of rows) {
    const cid = String(row?.__clusterId ?? '');
    if (!cid) continue;
    counts.set(cid, (counts.get(cid) ?? 0) + 1);
  }
  const byCluster = new Map<string, CacheStatusItem>();
  for (const item of statusItems ?? []) {
    if (item?.clusterId) byCluster.set(item.clusterId, item);
  }
  const out: ClusterGroupRow[] = [];
  for (const [cid, count] of counts) {
    const item = byCluster.get(cid);
    const { status, statusTone } = cacheStatusOf(item);
    out.push({
      cachedCount: count,
      clusterId: cid,
      clusterName: clusterNameOf(cid),
      latestUpdate:
        item?.incrementalSyncEndTime || item?.fullSyncEndTime || '',
      status,
      statusTone,
    });
  }
  return out.sort((a, b) => a.clusterName.localeCompare(b.clusterName));
}
