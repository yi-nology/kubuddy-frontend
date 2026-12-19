/**
 * 工作负载「发布版本历史」与「网络关系」的**纯计算层**。
 *
 * 真相源：
 *   · 原版 `ReplicaSets-CzMvrres.js`（版本历史列表 + 取数 + 回滚 + 删除）
 *   · 原版 `ReplicaSetsItem-BucRr5r5.js`（单个版本条目 + 回滚体构造）
 *   · 原版 `networkRelations-Dd_Y-wb-.js`（Service/Ingress/Endpoints 关系推断）
 */

/** 原版的版本号注解键。 */
export const REVISION_ANNOTATION = 'deployment.kubernetes.io/revision';

/** 版本历史条目。 */
export interface RevisionRow {
  /** 创建时间（原始 ISO）。 */
  creationTimestamp: string;
  /** 镜像摘要列表（容器镜像 + digest）。 */
  images: { digest: string; image: string; name: string }[];
  /** 该版本的副本集是否健康（replicas/readyReplicas 判定）。 */
  healthy: boolean;
  /** 是否是当前版本（与 workload 的 revision 注解相等）。 */
  isCurrent: boolean;
  /** 版本号（数字）。 */
  revision: number;
  /** 副本集对象名。 */
  replicaSetName: string;
  /** 副本集对象（原样，供 YAML 展示 / 删除 / 回滚）。 */
  replicaSet: any;
}

/**
 * 发布版本条目内嵌事件区的取数参数（原版 EventsRegardingObject 的 v()）。
 *
 * 原版逐字（index-0TLyv65N.js，EventsRegardingObject 的 v）：
 *   listK8sObjectInCache({ apiGroup:'', resource:'events', namespaced:true,
 *     clusterIdNamespaces:[ `${clusterId}/${namespace}` ], ownerUid1: regardingUid,
 *     pageNum, pageSize, orderBy:'creationTimestamp' })
 * 默认 pageSize = 10（原版 i.pageSize 的初值）。
 */
export function revisionEventsParams(
  clusterId: string,
  namespace: string,
  replicaSetUid: string,
  pageNum = 1,
  pageSize = REVISION_EVENT_PAGE_SIZE,
): Record<string, any> {
  return {
    apiGroup: '',
    clusterIdNamespaces: [`${clusterId}/${namespace}`],
    namespaced: true,
    orderBy: 'creationTimestamp',
    ownerUid1: replicaSetUid,
    pageNum,
    pageSize,
    resource: 'events',
  };
}

/** 原版 EventsRegardingObject 的 pageSize 初值。 */
export const REVISION_EVENT_PAGE_SIZE = 10;

/**
 * 事件区「全部事件 / 仅看告警」过滤（原版 c = warningOnly ? events.filter(type==='Warning') : events）。
 *
 * 原版逐字：`m?.data?.type==="Warning"` —— 注意原版比的是**未解包**的
 * `item.data.type`；本仓把事件行解包成 `EventRow`（字段直接平铺）后再比。
 */
export function filterRevisionEvents<T extends { type?: string }>(
  rows: T[],
  warningOnly: boolean,
): T[] {
  if (!warningOnly) return rows;
  return rows.filter((r) => r.type === 'Warning');
}

/**
 * 版本条目健康度（原版 ft()）。
 *
 * 原版逐字：replicas === 0 → 'info'；readyReplicas === replicas → 'success'；
 * readyReplicas === 0 → 'danger'；否则 'warning'。
 */
export function revisionHealth(
  replicaSet: any,
): 'danger' | 'info' | 'success' | 'warning' {
  const replicas = Number(replicaSet?.status?.replicas ?? 0);
  const ready = Number(replicaSet?.status?.readyReplicas ?? 0);
  if (replicas === 0) return 'info';
  if (ready === replicas) return 'success';
  if (ready === 0) return 'danger';
  return 'warning';
}

/** 健康度 → 中文文案（原版 status* 系列）。 */
export function revisionHealthText(
  health: 'danger' | 'info' | 'success' | 'warning',
): string {
  switch (health) {
    case 'danger': {
      return '异常';
    }
    case 'info': {
      return '已缩容';
    }
    case 'success': {
      return '正常';
    }
    default: {
      return '发布中';
    }
  }
}

/** 取副本集的版本号（无注解时原版显示 '-'）。 */
export function revisionOf(obj: any): null | number {
  const raw = obj?.metadata?.annotations?.[REVISION_ANNOTATION];
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * 从「该命名空间下的全部副本集」里筛出属于该 workload 的版本列表。
 *
 * 原版取数（ReplicaSets.js 的 refresh()）：
 *   1. GET apps/v1 replicasets?labelSelector=<workload 的 selector>；
 *   2. 再逐条比对 metadata.ownerReferences 里有没有 workload 的 uid；
 *   3. 命中的那些才是「版本」。
 *
 * ⚠️ 原版把 labelSelector 与 ownerReferences 都做了 —— 只靠 labelSelector 会把
 * 同标签的其它 workload 的副本集也拉进来。
 */
export function pickRevisions(
  replicaSets: any[],
  workload: any,
): RevisionRow[] {
  const workloadUid = String(workload?.metadata?.uid ?? '');
  const currentRevision = revisionOf(workload);
  const rows: RevisionRow[] = [];
  for (const rs of replicaSets ?? []) {
    const owners = rs?.metadata?.ownerReferences ?? [];
    const owned = owners.some((o: any) => String(o?.uid ?? '') === workloadUid);
    if (!owned) continue;
    const revision = revisionOf(rs);
    rows.push({
      creationTimestamp: String(rs?.metadata?.creationTimestamp ?? ''),
      healthy: revisionHealth(rs) === 'success',
      images: revisionImages(rs),
      isCurrent: revision !== null && revision === currentRevision,
      revision: revision ?? -1,
      replicaSet: rs,
      replicaSetName: String(rs?.metadata?.name ?? ''),
    });
  }
  // 版本号倒序（原版：#17 在最前，当前版本在最上）。
  return rows.toSorted((a, b) => b.revision - a.revision);
}

/**
 * 版本条目的镜像摘要（原版 ReplicaSetsItem 的 x()）。
 *
 * 原版逐字：initContainers 在前、containers 在后；
 * digest 从 status 里取 `sha256:` 前缀（至少 8 位十六进制）。
 */
export function revisionImages(
  replicaSet: any,
): { digest: string; image: string; name: string }[] {
  const spec = replicaSet?.spec?.template?.spec;
  if (!spec) return [];
  const statuses =
    replicaSet?.status?.containerStatuses ??
    replicaSet?.status?.initContainerStatuses ??
    [];
  const digestOf = (name: string): string => {
    const hit = statuses.find((s: any) => s?.name === name)?.imageID;
    if (!hit) return '';
    const matched = String(hit).match(/@sha256:([a-f0-9]{8,})/i);
    return matched ? matched[0] : '';
  };
  const collect = (
    list: any,
  ): { digest: string; image: string; name: string }[] =>
    (Array.isArray(list) ? list : []).map((c) => ({
      digest: digestOf(c?.name),
      image: String(c?.image ?? ''),
      name: String(c?.name ?? ''),
    }));
  return [...collect(spec.initContainers), ...collect(spec.containers)];
}

/**
 * 构造「回滚到该版本」的请求体（原版 ReplicaSetsItem 的 vt()）。
 *
 * 原版逐字：
 *   1. origin = workload 的深拷贝（去掉 template.metadata.creationTimestamp）；
 *   2. data = workload 的深拷贝，把 spec.template 换成**副本集的 template**，
 *      并把 template.metadata.labels 换成 workload 的 spec.selector.matchLabels
 *      （副本集的 pod-template-hash 标签必须去掉，否则选择器匹配不上）；
 *   3. PUT 整个 workload。
 *
 * ⚠️ 这是最容易写错的一段：直接 PUT 副本集的 template 会带上
 * pod-template-hash，导致选择器失配、滚动更新起不来。
 */
export function buildRollbackBody(workload: any, replicaSet: any): any {
  // ⚠️ 不能用 structuredClone：入参可能是 Vue 的**响应式代理**，
  // structuredClone 对 Proxy 会抛 DataCloneError
  // （实测：点击「回滚到 #N」时 Vue 运行时错误，PUT 根本没发出）。
  // 这里用 JSON 往返做深拷贝（对象都是 apiserver 的 JSON 体，可安全序列化）。
  // eslint-disable-next-line unicorn/prefer-structured-clone -- 响应式 Proxy 不能 structuredClone
  const origin = JSON.parse(JSON.stringify(workload ?? {}));
  // eslint-disable-next-line unicorn/prefer-structured-clone -- 响应式 Proxy 不能 structuredClone
  const template = JSON.parse(JSON.stringify(replicaSet?.spec?.template ?? {}));
  if (origin?.spec?.template?.metadata) {
    delete origin.spec.template.metadata.creationTimestamp;
  }
  if (template?.metadata) {
    delete template.metadata.labels;
    delete template.metadata.creationTimestamp;
    template.metadata.labels = {
      ...workload?.spec?.selector?.matchLabels,
    };
  }
  origin.spec = origin.spec ?? {};
  origin.spec.template = template;
  return origin;
}

// ---------------------------------------------------------------------------
// 网络关系（原版 networkRelations.js）
// ---------------------------------------------------------------------------

/** Service 的就绪状态。 */
export type ServiceReadiness =
  | 'no-endpoints'
  | 'not-ready'
  | 'partial'
  | 'ready'
  | 'unknown';

/** 网络面板的一条 Service 记录。 */
export interface NetworkServiceRow {
  /** 集群 IP（None ⇒ Headless，空 ⇒ —）。 */
  clusterIP: string;
  /** 端口描述（原版格式 port → targetPort/protocol）。 */
  ports: string;
  /** 就绪数。 */
  ready: number;
  /** 就绪状态。 */
  state: ServiceReadiness;
  /** Service 名。 */
  name: string;
  /** 总后端数。 */
  total: number;
  /** Service 类型。 */
  type: string;
}

/** 取容器组模板标签（原版 v()）。 */
export function templateLabels(workload: any): Record<string, string> {
  return workload?.spec?.template?.metadata?.labels ?? {};
}

/**
 * 标签是否被选择器完全覆盖（原版 k()）。
 *
 * 原版逐字：labels 的每个键都要在 selector 里取到**相同**的值。
 */
export function labelsMatch(
  labels: Record<string, string>,
  selector: Record<string, string>,
): boolean {
  if (!labels) return false;
  const keys = Object.keys(labels);
  if (keys.length === 0) return false;
  return keys.every((k) => selector[k] === labels[k]);
}

/**
 * 挑出「选择器匹配该工作负载模板标签」的 Service（原版 A()）。
 */
export function matchServices(workload: any, services: any[]): any[] {
  const labels = templateLabels(workload);
  return (Array.isArray(services) ? services : []).filter((s: any) =>
    labelsMatch(labels, s?.spec?.selector ?? {}),
  );
}

/** Service 的类型 + 集群 IP（原版 S()）。 */
export function serviceTypeAndIp(service: any): {
  clusterIP: string;
  type: string;
} {
  const type = service?.spec?.type || 'ClusterIP';
  const raw = service?.spec?.clusterIP || '';
  let clusterIP = raw;
  if (raw === 'None') clusterIP = 'Headless';
  else if (!raw) clusterIP = '—';
  return { clusterIP, type };
}

/** 端口描述（原版 I()）。 */
export function servicePorts(service: any): string {
  const ports = service?.spec?.ports ?? [];
  if (ports.length === 0) return '';
  return ports
    .map((p: any) => {
      const target = p?.targetPort ?? p?.port;
      const protocol = p?.protocol || 'TCP';
      return `${p?.port} → ${target}/${protocol}`;
    })
    .join('，');
}

/** Endpoints ⇒ 每个 Service 的就绪/总数（原版 b()）。 */
export function endpointCounts(
  endpoints: any[],
): Map<string, { ready: number; total: number }> {
  const map = new Map<string, { ready: number; total: number }>();
  for (const ep of endpoints ?? []) {
    const name = ep?.metadata?.name;
    if (!name) continue;
    let ready = 0;
    let total = 0;
    for (const subset of ep?.subsets ?? []) {
      ready += (subset?.addresses ?? []).length;
      total += (subset?.notReadyAddresses ?? []).length;
    }
    map.set(name, { ready, total: ready + total });
  }
  return map;
}

/** 就绪状态判定（原版 $()）。 */
export function readinessState(
  ready: number,
  total: number,
  known: boolean,
): ServiceReadiness {
  if (!known) return 'unknown';
  if (total <= 0) return 'no-endpoints';
  if (ready <= 0) return 'not-ready';
  if (ready < total) return 'partial';
  return 'ready';
}

/** 就绪状态排序权重（原版 y()，小的排前）。 */
export function readinessRank(state: ServiceReadiness): number {
  switch (state) {
    case 'no-endpoints': {
      return 1;
    }
    case 'not-ready': {
      return 0;
    }
    case 'partial': {
      return 2;
    }
    case 'unknown': {
      return 3;
    }
    default: {
      return 4;
    }
  }
}

/**
 * 组装网络面板的 Service 列表（原版 C()）。
 *
 * 原版逐字：按就绪状态升序排（同状态按名称）。
 */
export function buildNetworkServices(
  workload: any,
  input: { endpoints?: any[]; services?: any[] },
): NetworkServiceRow[] {
  const services = matchServices(workload, input.services ?? []);
  const counts = endpointCounts(input.endpoints ?? []);
  const rows = services.map((service: any) => {
    const name = String(service?.metadata?.name ?? '');
    const { clusterIP, type } = serviceTypeAndIp(service);
    const hit = counts.get(name);
    const ready = hit?.ready ?? 0;
    const total = hit?.total ?? 0;
    const known = Boolean(hit);
    return {
      clusterIP,
      name,
      ports: servicePorts(service),
      ready,
      state: readinessState(ready, total, known),
      total,
      type,
    };
  });
  return rows.toSorted(
    (a, b) =>
      readinessRank(a.state) - readinessRank(b.state) ||
      a.name.localeCompare(b.name),
  );
}
