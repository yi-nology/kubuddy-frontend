import { parseCPU, parseMemory } from '#/utils/quantity';

import { HOME_TEXT } from './constants';

/** 集群缓存里的一条对象（原版 ClusterCacheItem：clusterId + data + healthValue …）。 */
export interface CacheItem {
  clusterId?: string;
  data?: any;
  healthValue?: number;
}

/**
 * K8s Kind → 资源名（对齐原版前端的映射表）。
 *
 * 用于把缓存里的对象 kind 翻成「详情页路径」需要的 resource 段。
 *
 * 覆盖范围 = 后端菜单里 **hasDetailsPage: true** 的资源
 * （kubuddy/pkg/resources/menu/menu-k8s.yaml）—— 只有这些资源才有
 * 详情页路由，表外的 kind 拼出来的路径没有路由可落。
 */
const KIND_TO_RESOURCE: Record<string, string> = {
  CSIStorageCapacity: 'csistoragecapacities',
  CSIDriver: 'csidrivers',
  CSINode: 'csinodes',
  ClusterRole: 'clusterroles',
  ClusterRoleBinding: 'clusterrolebindings',
  ConfigMap: 'configmaps',
  CronJob: 'cronjobs',
  DaemonSet: 'daemonsets',
  Deployment: 'deployments',
  EndpointSlice: 'endpointslices',
  FlowSchema: 'flowschemas',
  Gateway: 'gateways',
  GatewayClass: 'gatewayclasses',
  GRPCRoute: 'grpcroutes',
  HTTPRoute: 'httproutes',
  HorizontalPodAutoscaler: 'horizontalpodautoscalers',
  Ingress: 'ingresses',
  IngressClass: 'ingressclasses',
  Job: 'jobs',
  Lease: 'leases',
  LimitRange: 'limitranges',
  MutatingWebhookConfiguration: 'mutatingwebhookconfigurations',
  Namespace: 'namespaces',
  NetworkPolicy: 'networkpolicies',
  Node: 'nodes',
  PersistentVolume: 'persistentvolumes',
  PersistentVolumeClaim: 'persistentvolumeclaims',
  Pod: 'pods',
  PodDisruptionBudget: 'poddisruptionbudgets',
  PodSchedulingReadiness: 'podschedulingreadiness',
  PriorityClass: 'priorityclasses',
  PriorityLevelConfiguration: 'prioritylevelconfigurations',
  ReferenceGrant: 'referencegrants',
  ResourceClaim: 'resourceclaims',
  ResourceClaimTemplate: 'resourceclaimtemplates',
  ResourceQuota: 'resourcequotas',
  ResourceSlice: 'resourceslices',
  Role: 'roles',
  RoleBinding: 'rolebindings',
  RuntimeClass: 'runtimeclasses',
  Secret: 'secrets',
  Service: 'services',
  ServiceAccount: 'serviceaccounts',
  StatefulSet: 'statefulsets',
  StorageClass: 'storageclasses',
  TCPRoute: 'tcproutes',
  TLSRoute: 'tlsroutes',
  UDPRoute: 'udproutes',
  ValidatingAdmissionPolicy: 'validatingadmissionpolicies',
  ValidatingAdmissionPolicyBinding: 'validatingadmissionpolicybindings',
  ValidatingWebhookConfiguration: 'validatingwebhookconfigurations',
  VolumeAttachment: 'volumeattachments',
  VolumeSnapshot: 'volumesnapshots',
  VolumeSnapshotClass: 'volumesnapshotclasses',
};

/** apiVersion → { apiGroup, version }（'apps/v1' ⇒ apps/v1；'v1' ⇒ core/v1）。 */
export function parseApiVersion(apiVersion = ''): {
  apiGroup: string;
  version: string;
} {
  const v = apiVersion;
  const i = v.indexOf('/');
  if (i === -1) return { apiGroup: '', version: v };
  return { apiGroup: v.slice(0, i), version: v.slice(i + 1) };
}

/**
 * 对象详情页路径（对齐原版的构造规则）。
 *
 * 原版路径形如：
 *   /k8s/:clusterId/apps/:version/namespaces/:namespace/deployments/:name
 *   /k8s/:clusterId/api/:version/namespaces/:namespace/pods/:name
 */
export function objectDetailPath(params: {
  apiVersion?: string;
  clusterId?: string;
  kind?: string;
  name?: string;
  namespace?: string;
  resource?: string;
}): null | string {
  const { apiVersion, clusterId, kind, name, namespace } = params;
  if (!clusterId || !name) return null;
  const resource = params.resource || (kind ? KIND_TO_RESOURCE[kind] : '');
  if (!resource) return null;
  const parsed = parseApiVersion(apiVersion);
  const version = parsed.version || 'v1';
  const group = parsed.apiGroup || 'api';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s/${clusterId}/${group}/${version}${ns}/${resource}/${name}`;
}

/** 数字兜底（非 number 一律当 0）。 */
function num(v: unknown): number {
  return typeof v === 'number' ? v : 0;
}

/** 数字兜底（非 number 用默认值）。 */
function numOr(v: unknown, fallback: number): number {
  return typeof v === 'number' ? v : fallback;
}

/** 容器等待/终止原因（取第一个非空的 waiting.reason / terminated.reason）。 */
function containerReason(status: any): string {
  const list = Array.isArray(status?.containerStatuses)
    ? status.containerStatuses
    : [];
  for (const c of list) {
    const r = c?.state?.waiting?.reason ?? c?.state?.terminated?.reason;
    if (typeof r === 'string' && r.length > 0) return r;
  }
  return '';
}

/**
 * 异常工作负载的「原因」（按 kind 分别计算，不写死文案）。
 *
 *   Pod        → phase · 容器等待/终止原因（没有原因就只有 phase）
 *   Deployment → availableReplicas/replicas
 *   StatefulSet→ readyReplicas/replicas
 *   DaemonSet  → numberReady/desiredNumberScheduled
 *   Job        → succeeded/completions
 *   CronJob    → 最近一次调度成功 / 有调度记录但无成功记录
 */
export function workloadReason(data: any): string {
  switch (data?.kind) {
    case 'CronJob': {
      return data?.status?.lastSuccessfulTime
        ? HOME_TEXT.cronJobLastRunSucceeded
        : HOME_TEXT.cronJobLastRunFailed;
    }
    case 'DaemonSet': {
      return `${num(data?.status?.numberReady)}/${num(data?.status?.desiredNumberScheduled)}`;
    }
    case 'Deployment': {
      return `${num(data?.status?.availableReplicas)}/${numOr(data?.spec?.replicas, 1)}`;
    }
    case 'Job': {
      return `${num(data?.status?.succeeded)}/${numOr(data?.status?.completions, 1)}`;
    }
    case 'Pod': {
      const s = data?.status;
      if (!s) return '-';
      const phase = s.phase || '-';
      const reason = containerReason(s);
      return reason ? `${phase} · ${reason}` : phase;
    }
    case 'StatefulSet': {
      return `${num(data?.status?.readyReplicas)}/${numOr(data?.spec?.replicas, 1)}`;
    }
    default: {
      return '-';
    }
  }
}

/** 「类型」列的标签着色（Pod=danger，工作负载=warning，Job/CronJob=info）。 */
export function tagTypeForKind(
  kind?: string,
): '' | 'danger' | 'info' | 'warning' {
  if (kind === 'Pod') return 'danger';
  if (kind === 'Deployment' || kind === 'StatefulSet' || kind === 'DaemonSet')
    return 'warning';
  if (kind === 'Job' || kind === 'CronJob') return 'info';
  return '';
}

/** 时间格式化（YYYY-MM-DD HH:mm:ss，空值 ⇒ '-'）。 */
export function formatDateTime(raw?: string): string {
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.replace('T', ' ').slice(0, 19);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// ===== 集群用量（原版 ClusterCard 的 Z / ee / te / $ 与首页 he / fe / _e / le / ne 口径）=====

/** 用量条 / 仪表盘的色调（原版 F()：>90 danger，>=80 warning，否则 primary）。 */
export type UsageTone = 'danger' | 'primary' | 'warning';

/** 当前集群用量（原版 ClusterCard Z() 的返回值）。 */
export interface ClusterUsage {
  available: boolean;
  cpuPercent: number;
  cpuTotalMilli: number;
  cpuUsedMilli: number;
  memoryPercent: number;
  memoryTotalBytes: number;
  memoryUsedBytes: number;
}

const GIB = 1024 ** 3;

/**
 * 由「节点列表 + metrics-server 节点用量」聚合出集群用量。
 *
 * 口径逐字对齐原版：容量取 nodes[].status.allocatable，用量取
 * nodeMetrics[].usage；可用性 = 容量 > 0 且 metrics 有数据。
 */
export function computeClusterUsage(
  nodes: any[] | null | undefined,
  nodeMetrics: any[] | null | undefined,
): ClusterUsage {
  const nodeList = Array.isArray(nodes) ? nodes : [];
  const metricList = Array.isArray(nodeMetrics) ? nodeMetrics : [];
  const cpuTotal = nodeList.reduce(
    (sum, n) => sum + parseCPU(n?.status?.allocatable?.cpu),
    0,
  );
  const memTotal = nodeList.reduce(
    (sum, n) => sum + parseMemory(n?.status?.allocatable?.memory),
    0,
  );
  const cpuUsed = metricList.reduce(
    (sum, m) => sum + parseCPU(m?.usage?.cpu),
    0,
  );
  const memUsed = metricList.reduce(
    (sum, m) => sum + parseMemory(m?.usage?.memory),
    0,
  );
  return {
    available: cpuTotal > 0 && memTotal > 0 && metricList.length > 0,
    cpuPercent: cpuTotal > 0 ? (cpuUsed / cpuTotal) * 100 : 0,
    cpuTotalMilli: cpuTotal * 1000,
    cpuUsedMilli: cpuUsed * 1000,
    memoryPercent: memTotal > 0 ? (memUsed / memTotal) * 100 : 0,
    memoryTotalBytes: memTotal,
    memoryUsedBytes: memUsed,
  };
}

/** 百分比 ⇒ 色调（原版 F()）。 */
export function toneForPercent(percent: number): UsageTone {
  if (percent > 90) return 'danger';
  if (percent >= 80) return 'warning';
  return 'primary';
}

/** mCPU ⇒ 核数文案（原版 ee()：>=100 取整，否则一位小数）。 */
export function formatCores(milli: number): string {
  const cores = milli / 1000;
  return cores >= 100 ? cores.toFixed(0) : cores.toFixed(1);
}

/** 字节 ⇒ GiB 文案（原版 te()：一位小数）。 */
export function formatGiB(bytes: number): string {
  return (bytes / GIB).toFixed(1);
}

/** 百分比文案（原版 $()：一位小数 + %）。 */
export function formatPercent(percent: number): string {
  return `${percent.toFixed(1)}%`;
}

/** 百分比收敛到 0–100（null / 非有限值 ⇒ null）。 */
export function clampPercent(value: unknown): null | number {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, value));
}

/** 节点 Pod 总量（原版 Q()：无数据 ⇒ null）。 */
export function podCountOnNodes(
  list: Array<{ count?: number }> | null | undefined,
): null | number {
  if (!Array.isArray(list)) return null;
  return list.reduce((sum, item) => sum + (item?.count || 0), 0);
}

/** 事件列表里的 Warning 条数（原版 X()）。 */
export function warningEventCount(
  items: Array<{ data?: { type?: string } }> | null | undefined,
): number {
  if (!Array.isArray(items)) return 0;
  return items.filter((item) => item?.data?.type === 'Warning').length;
}

/** 问题面板「同步异常的资源」一行（原版 Re() 的返回项）。 */
export interface ResourceProblemRow {
  apiGroup: string;
  failureInfo?: any;
  fullSyncStatus?: string;
  incrementalSyncStatus?: string;
  key: string;
  objectCount?: number;
  reason?: string;
  resource: string;
}

/** 集群问题类别（原版 ClusterProblemPanel N()）。 */
export type ClusterProblemKind =
  | 'healthy'
  | 'import-failed'
  | 'syncing'
  | 'unknown'
  | 'unreachable';

/** 集群问题类别判定（原版 N()：importStatus 优先，其次 healthStatus）。 */
export function clusterProblemKind(cluster: any): ClusterProblemKind {
  if (!cluster) return 'unknown';
  if (cluster.importStatus === 'importing') return 'syncing';
  if (cluster.importStatus === 'failed') return 'import-failed';
  if (cluster.healthStatus === 'error') return 'unreachable';
  if (cluster.healthStatus === 'ready') return 'healthy';
  return 'unknown';
}

/** 集群是否健康（原版 Ae()：非 healthy 就要展示问题面板）。 */
export function isClusterHealthy(cluster: any): boolean {
  return clusterProblemKind(cluster) !== 'healthy';
}
