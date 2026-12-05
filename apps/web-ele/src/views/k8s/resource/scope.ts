/**
 * 范围（scope）模型 —— 逐条对齐上游 `useInflight-CHkosOoA.js`（useScopeBar + D()/ne()/se()）
 * 与 `kbCachedList-D2Uy69XJ.js`（多选树）/ `k8sList-BDZsbdvn.js`（单节点树）的取数口径。
 *
 * 上游把「查哪些对象」收敛成一个范围列表，元素两种形态：
 *   - `{clusterId}/*`  ⇒ 整个集群；
 *   - `{clusterId}/{namespace}` ⇒ 具体名称空间。
 *
 * 两条**必须保持**的上游语义（2026-12-05 实测取证）：
 *  1. **没选范围 ⇒ 不发明细请求**。上游 k8sList 的 request-api 第一句就是
 *     `if (!singleNodeClusterLevel) return { list: [], total: 0 }`；
 *     实测原版 /k8s/api/namespaces 首屏 performance 里只有集群树请求，没有 list 请求，
 *     页面上是「当前范围内没有 namespaces」的空态 —— 不是「发了请求返回 0 行」。
 *  2. **没选集群就等于没选范围**，绝不用「当前集群」兜底：
 *     兜底会让首屏出现行数而原版是 0 行，这正是此前 21 个页面「一侧 0 行」的根因。
 */

/** 范围模式：tree = 多范围（勾选集群/名称空间树），search = 单范围。 */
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

/**
 * 归一（去重 + `cid/*` 覆盖同集群的 `cid/ns`）。
 *
 * 上游 el-tree 勾满父节点时 check-strictly=false 会把子节点也算作已选，
 * 但 `*` 已覆盖 ⇒ 上游 D() 计数时同样把被覆盖的名称空间剔掉（这里提前做掉，
 * 顺便让请求参数与 URL 都稳定）。
 */
export function normalizeScopes(scopes: string[]): string[] {
  const set = new Set((scopes ?? []).filter(Boolean));
  const clusterKeys = new Set<string>();
  const nsKeys: string[] = [];
  for (const key of set) {
    if (key.endsWith('/*')) clusterKeys.add(key);
    else nsKeys.push(key);
  }
  const out = [...clusterKeys];
  for (const key of nsKeys) {
    const idx = key.indexOf('/');
    if (idx > 0 && clusterKeys.has(`${key.slice(0, idx)}/*`)) continue;
    out.push(key);
  }
  return out;
}

/** 上游 D()：范围计数（`cid/*` 覆盖同集群的 `cid/ns` 后只算一项）。 */
export function countScopes(scopes: string[]): number {
  // normalizeScopes 已把「被 cid/* 覆盖的 cid/ns」剔掉 ⇒ 长度就是上游 D() 的计数。
  return normalizeScopes(scopes).length;
}

/** 上游 ne()：范围列表首项 ⇒ 单范围两级（集群级给 namespace='*'）。 */
export function firstScopeOf(
  scopes: string[],
  namespaced: boolean,
): {
  clusterId: string;
  namespace: string;
} {
  const first = (normalizeScopes(scopes).find(Boolean) ?? '').trim();
  const idx = first.indexOf('/');
  if (idx > 0) {
    return {
      clusterId: first.slice(0, idx),
      namespace: namespaced ? first.slice(idx + 1) || '*' : '*',
    };
  }
  return { clusterId: first.replace(/\/\*$/, ''), namespace: '*' };
}

/** 上游 se()：范围 ⇒ 人类可读文案（`集群 / 名称空间`，未限定名称空间给 `*`）。 */
export function scopeLabelOf(
  item: { clusterId: string; namespace: string },
  clusterNameOf: (cid: string) => string,
  namespaced: boolean,
): string {
  const cluster = clusterNameOf(item.clusterId) || item.clusterId || '-';
  if (!namespaced) return cluster;
  const ns = !item.namespace || item.namespace === '*' ? '*' : item.namespace;
  return `${cluster} / ${ns}`;
}

/**
 * URL `?scopes=`（逗号串或数组）⇒ 范围列表。
 *
 * 上游 parseScopes 会按 namespaced 过滤：集群级资源上就算传了 `cid/ns`
 * 也退化成 `cid/*`（否则后端按 cluster_id_and_k8s_namespace 过滤匹配不到集群级对象）。
 */
export function parseScopeQuery(raw: unknown, namespaced: boolean): string[] {
  const parts: string[] = [];
  const push = (value: unknown) => {
    if (typeof value !== 'string') return;
    for (const one of value.split(',')) {
      const text = one.trim();
      if (text) parts.push(text);
    }
  };
  if (Array.isArray(raw)) raw.forEach((one) => push(one));
  else push(raw);
  return parts
    .map((key) => {
      const item = parseScopeKey(key);
      if (!item.clusterId) return '';
      return scopeKeyOf({
        clusterId: item.clusterId,
        namespace: namespaced ? item.namespace : '',
      });
    })
    .filter(Boolean);
}

/** 当前是否真的选了范围（空 = 原版口径下**不发明细请求**）。 */
export function hasScope(params: {
  clusterId: string;
  mode: ScopeMode;
  scopes: string[];
}): boolean {
  if (params.mode === 'search')
    return Boolean(String(params.clusterId ?? '').trim());
  return normalizeScopes(params.scopes).length > 0;
}

/**
 * 范围 ⇒ 列表请求参数（对齐上游 W() + gt()）。
 *
 * 没选范围时返回 `{}` —— 调用方必须**据此不发请求**（见 hasScope），
 * 而不是拿 `{}` 去查全量：上游空范围不会调 listK8sObjectDirectly。
 */
export function buildScopeQuery(params: {
  clusterId: string;
  mode: ScopeMode;
  namespace: string;
  scopes: string[];
}): Record<string, string> {
  const { clusterId, mode, namespace, scopes } = params;
  if (mode === 'search') {
    const cid = String(clusterId ?? '').trim();
    if (!cid) return {};
    const ns = String(namespace ?? '').trim();
    if (!ns || ns === '*') return { clusterId: cid };
    return { clusterIdNamespaces: `${cid}/${ns}` };
  }
  const list = normalizeScopes(scopes);
  if (list.length === 0) return {};
  return { clusterIdNamespaces: list.join(',') };
}

/**
 * 「新增」时落到的目标范围（上游 ge() 的 createInScope）。
 *
 * - 单范围：直接用两个下拉；
 * - 多范围：取勾选首项；了一项都没勾 ⇒ 取树里第一个集群；
 *   名称空间级资源且落在「整个集群」上 ⇒ 退到该集群的第一个名称空间
 *   （上游同款：`if (namespace === '*' && namespaced) namespace = treeData[cid].children[0].name`）。
 */
export function createScopeOf(params: {
  clusterId: string;
  firstNamespaceOf: (cid: string) => string;
  mode: ScopeMode;
  namespace: string;
  namespaced: boolean;
  scopes: string[];
  treeClusters: string[];
}): { clusterId: string; namespace: string } {
  const { mode, namespaced } = params;
  if (mode === 'search') {
    return { clusterId: params.clusterId, namespace: params.namespace || '*' };
  }
  let item =
    normalizeScopes(params.scopes).length > 0
      ? firstScopeOf(params.scopes, namespaced)
      : { clusterId: params.treeClusters[0] ?? '', namespace: '*' };
  if (namespaced && (!item.namespace || item.namespace === '*')) {
    item = {
      ...item,
      namespace: params.firstNamespaceOf(item.clusterId) || '',
    };
  }
  return item;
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
  /** 资源 Kind（如 `Pod`，面板标题用）。 */
  k8sKind?: string;
  /** 资源名（复数，面板标题用）。 */
  k8sResourceName?: string;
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
  clusterNameOf: (cid: string) => string;
  rows: Array<Record<string, any>>;
  statusItems: CacheStatusItem[];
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
      latestUpdate: item?.incrementalSyncEndTime || item?.fullSyncEndTime || '',
      status,
      statusTone,
    });
  }
  return out.toSorted((a, b) => a.clusterName.localeCompare(b.clusterName));
}
