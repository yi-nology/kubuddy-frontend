/**
 * 行展开面板的**纯函数层** —— 19 类面板共用的取值 / 归一 / 格式化逻辑。
 *
 * 口径逐字照抄原版 kuboard v4.3.7.1 前端 bundle（chunk 见 /tmp/kb20/expand-spec.md 附录 A）：
 *   · ConfigMap 大小        ← ConfigMapExpandedRow-gtTpN9U_.js 的 `T()`
 *   · Secret 长度           ← SecretPreviewRow-CH590_lW.js 的 `S()`
 *   · Job 时长              ← JobExpandedRow-D3qH2L2z.js 的 `pe()` / `ue()`
 *   · Role 动词排序         ← RoleExpandedRow-BxKiRVcd.js 的 `P()`
 *   · StatefulSet 访问模式  ← StatefulSetExpandedRow-DHs2muIG.js 的 `V()`
 *   · NetworkPolicy peer    ← networkPolicyInfo-VlhNGolZ.js 的 `k()`
 *   · 四类 Conditions 过滤  ← 规格附录 B
 *
 * ⚠️ roles / rolebindings 在原版是**扁平化**的（`data.rules` / `data.subjects` /
 *    `data.roleRef` 直接挂在对象上，不是 `spec.*`）⇒ 取值一律走
 *    `flatValue(raw, key)`（先扁平、后回落 spec）。
 */
import dayjs from 'dayjs';

/** 面板统一 props（父会话的调度器按这个契约调用）。 */
export interface PanelProps {
  /** API 组（core 组是空串）。 */
  apiGroup?: string;
  /** 集群 id（多集群缓存行可能与当前集群不同）。 */
  clusterId?: string;
  /** 集群 K8s 版本（如 `v1.32.5+k3s1`）；未知按 >= 1.24 处理。 */
  clusterVersion?: string;
  /** 资源名（pods / deployments …）。 */
  resource?: string;
  /** 列表行。 */
  row: any;
}

/**
 * 展开面板里的时间渲染（原版 `dayjs(t).format('YYYY-MM-DD HH:mm:ssZ')`）。
 *
 * 实测原版 HPA 伸缩条件的「时间」列形如 `2026-11-05 19:15:31+00:00`；
 * 直接渲染 API 的 ISO 串会变成 `2026-11-05T19:15:31Z`（形态不同，对拍即差）。
 */
/** null/undefined 判定（`== null` 的严格等价写法，覆盖 null 与 undefined 两种空值）。 */
export function isNil(value: unknown): value is null | undefined {
  return value === null || value === undefined;
}

export function formatPanelTime(value: unknown): string {
  if (isNil(value) || value === '') return '-';
  const d = dayjs(String(value));
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm:ssZ') : String(value);
}

/** 数值归一（原版 `num()`：非有限数一律 0）。 */
export function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 行 ⇒ 原始 K8s 对象。
 *
 * 契约：原始对象在 `row.__raw`；取不到时回落 `row.data ?? row`。
 */
export function rawOf(row: any): any {
  if (row && typeof row === 'object') {
    if (row.__raw) return row.__raw;
    if (row.data) return row.data;
  }
  return row ?? {};
}

/** roles / rolebindings 的扁平字段取值（先扁平、后回落 `spec.*`）。 */
export function flatValue(raw: any, key: string): any {
  return raw?.[key] ?? raw?.spec?.[key];
}

/** 对象取值（非数组对象才认，数组按空处理）。 */
export function plainObject(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}

/** 标签集合 ⇒ `k=v` 列表（原版 `labelsText()`）。 */
export function labelsList(labels: unknown): string[] {
  const obj = plainObject(labels);
  return Object.keys(obj)
    .filter((key) => obj[key] !== undefined && obj[key] !== null)
    .map((key) => `${key}=${obj[key]}`);
}

/** 标签集合 ⇒ `k=v` 逗号连接串（原版 `m()`：逗号后**无**空格）。 */
export function labelsText(labels: unknown): string {
  return labelsList(labels).join(',');
}

/** 标签集合 ⇒ `k=v` 逗号加空格连接串（spec 里 `k=v 逗号加空格` 的那几处）。 */
export function labelsJoined(labels: unknown): string {
  return labelsList(labels).join(', ');
}

// ---------------------------------------------------------------------------
// ConfigMap
// ---------------------------------------------------------------------------

/** ConfigMap 的 `data`（非对象按空处理）。 */
export function cmData(data: any): Record<string, any> {
  return plainObject(data?.data);
}

/** ConfigMap 的 `binaryData`（非对象按空处理）。 */
export function cmBinaryData(data: any): Record<string, any> {
  return plainObject(data?.binaryData);
}

/** ConfigMap 数据条目数。 */
export function cmDataCount(data: any): number {
  return Object.keys(cmData(data)).length;
}

/** ConfigMap 二进制条目数（只数键，不展示内容）。 */
export function cmBinaryCount(data: any): number {
  return Object.keys(cmBinaryData(data)).length;
}

/** ConfigMap 大小（字节）：只统计 `data`，**不含** `binaryData`。 */
export function cmSizeBytes(data: any): number {
  const obj = cmData(data);
  let total = 0;
  for (const key of Object.keys(obj)) {
    total += new TextEncoder().encode(obj[key] ?? '').length;
  }
  return total;
}

/**
 * 字节数 ⇒ 人类可读体积（原版 `T()`）：
 *   < 1024 ⇒ `n B`；否则逐级除 1024（KB/MB/GB/TB），
 *   缩放值 >= 10 保留 0 位小数、否则 1 位；非有限数或负数 ⇒ `0 B`。
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let scaled = bytes / 1024;
  let index = 0;
  while (scaled >= 1024 && index < units.length - 1) {
    scaled /= 1024;
    index += 1;
  }
  return `${scaled.toFixed(scaled >= 10 ? 0 : 1)} ${units[index]}`;
}

// ---------------------------------------------------------------------------
// Secret
// ---------------------------------------------------------------------------

/** Secret 的 `data`（非对象按空处理）。 */
export function secretData(data: any): Record<string, any> {
  return plainObject(data?.data);
}

/** Secret 数据条目数。 */
export function secretDataCount(data: any): number {
  return Object.keys(secretData(data)).length;
}

/**
 * Secret 值的**长度**文案（原版 `S()`）—— 只给体积，不给明文：
 *   base64 串长度 × 0.75 近似解码字节数；< 1024 ⇒ `n B`；< 1MB ⇒ `x.x KB`；否则 `x.x MB`。
 */
export function secretLengthText(value: unknown): string {
  if (!value) return '0 B';
  const bytes = String(value).length * 0.75;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// Pod 容器
// ---------------------------------------------------------------------------

/** 容器的全部状态（init 在前）。 */
export function containerStatuses(data: any): any[] {
  const init = Array.isArray(data?.status?.initContainerStatuses)
    ? data.status.initContainerStatuses
    : [];
  const main = Array.isArray(data?.status?.containerStatuses)
    ? data.status.containerStatuses
    : [];
  return [...init, ...main];
}

/** 单个容器的状态文案（原版 `f()`）：Running / Waiting 原因 / 终止原因 / `-`。 */
export function containerStatusOf(data: any, name: string): string {
  const hit = containerStatuses(data).find((item) => item?.name === name);
  if (!hit) return '-';
  if (hit.state?.running) return 'Running';
  if (hit.state?.waiting) {
    const reason = hit.state.waiting.reason || 'Waiting';
    return reason === 'CrashLoopBackOff' ? 'CrashLoopBackOff' : reason;
  }
  if (hit.state?.terminated) return hit.state.terminated.reason || 'Terminated';
  return '-';
}

/** 单个容器的重启次数。 */
export function containerRestarts(data: any, name: string): number {
  const hit = containerStatuses(data).find((item) => item?.name === name);
  return num(hit?.restartCount ?? 0);
}

/** 容器状态 ⇒ el-tag 的 type（原版 `p()`）。 */
export function containerStatusTone(status: string): string {
  if (status === 'Running' || status === 'Completed') return 'success';
  if (
    status === 'CrashLoopBackOff' ||
    status === 'Error' ||
    status === 'ImagePullBackOff' ||
    status === 'ErrImagePull'
  ) {
    return 'danger';
  }
  if (
    status === 'Waiting' ||
    status === 'Pending' ||
    status === 'ContainerCreating' ||
    status === 'PodInitializing'
  ) {
    return 'warning';
  }
  return 'info';
}

/** 容器表行（init 在前，原版 `PodExpandedRow` 的 `v`）。 */
export interface PodContainerRow {
  image: string;
  isInit: boolean;
  name: string;
  restarts: number;
  status: string;
}

/** Pod 的容器表行（init 容器在前）。 */
export function podContainerRows(data: any): PodContainerRow[] {
  const init = Array.isArray(data?.spec?.initContainers)
    ? data.spec.initContainers
    : [];
  const main = Array.isArray(data?.spec?.containers)
    ? data.spec.containers
    : [];
  const rows: PodContainerRow[] = [];
  const push = (container: any, isInit: boolean) => {
    const name = container?.name ?? '-';
    rows.push({
      image: container?.image ?? '',
      isInit,
      name,
      restarts: containerRestarts(data, name),
      status: containerStatusOf(data, name),
    });
  };
  for (const container of init) push(container, true);
  for (const container of main) push(container, false);
  return rows;
}

// ---------------------------------------------------------------------------
// Conditions（四类资源的过滤差异见规格附录 B）
// ---------------------------------------------------------------------------

/** workload 三件套（deployments / statefulsets）保留的 condition type。 */
export const WORKLOAD_CONDITION_TYPES = [
  'Available',
  'Progressing',
  'ReplicaFailure',
];

/** daemonsets 只保留 Available。 */
export const DAEMONSET_CONDITION_TYPES = ['Available'];

/** jobs 保留的 condition type 与排序权重。 */
export const JOB_CONDITION_TYPES = [
  'Complete',
  'Failed',
  'Suspended',
  'FailureTarget',
];

export const JOB_CONDITION_ORDER: Record<string, number> = {
  Complete: 1,
  Failed: 0,
  FailureTarget: 3,
  Suspended: 2,
};

/** 取某个 type 的 condition。 */
export function conditionOf(data: any, type: string): any {
  const list = data?.status?.conditions;
  if (!Array.isArray(list)) return undefined;
  return list.find((item) => item?.type === type);
}

/** 按 type 过滤 conditions（**不**按 status 过滤）。 */
export function conditionsByType(data: any, types: string[]): any[] {
  const list = data?.status?.conditions;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item) =>
      item && typeof item.type === 'string' && types.includes(item.type),
  );
}

/** deployments 的 Conditions。 */
export function deploymentConditions(data: any): any[] {
  return conditionsByType(data, WORKLOAD_CONDITION_TYPES);
}

/** statefulsets 的 Conditions。 */
export function statefulSetConditions(data: any): any[] {
  return conditionsByType(data, WORKLOAD_CONDITION_TYPES);
}

/** daemonsets 的 Conditions（只 Available）。 */
export function daemonSetConditions(data: any): any[] {
  return conditionsByType(data, DAEMONSET_CONDITION_TYPES);
}

/** jobs 的 Conditions（过滤 + 按 Failed → Complete → Suspended → FailureTarget 排序）。 */
export function jobConditions(data: any): any[] {
  return conditionsByType(data, JOB_CONDITION_TYPES).toSorted(
    (a, b) =>
      (JOB_CONDITION_ORDER[a.type] ?? 99) - (JOB_CONDITION_ORDER[b.type] ?? 99),
  );
}

// ---------------------------------------------------------------------------
// workload 进度（deployments 用原版 workloadStatus 口径）
// ---------------------------------------------------------------------------

/** 进度条配色（原版 progressColor-CWyPAOqO.js）。 */
export function progressColor(status: string): string {
  switch (status) {
    case 'exception': {
      return 'var(--el-color-danger)';
    }
    case 'success': {
      return 'var(--el-color-success)';
    }
    case 'warning': {
      return 'var(--el-color-warning)';
    }
    default: {
      return '';
    }
  }
}

export interface WorkloadStatus {
  available: number;
  current: number;
  desired: number;
  progressPercent: number;
  progressStatus: string;
  ready: number;
  updated: number;
}

/**
 * workload 的阶段判定（原版 workloadStatus 的 phase）。
 *
 * 注：不写成嵌套三元 —— oxfmt 会抹掉括号，而 eslint 的 unicorn/no-nested-ternary
 *    又要求括号 ⇒ 两个工具互相打架，只能拆成函数（同 detailHelpers.ts 的做法）。
 */
function workloadPhase(input: {
  complete: boolean;
  desired: number;
  failed: number;
  paused: boolean;
  scaled: boolean;
}): string {
  if (input.paused) return 'paused';
  if (input.desired === 0) return 'scaledToZero';
  if (input.failed > 0) return 'failed';
  if (input.complete && !input.scaled) return 'complete';
  return 'progressing';
}

/** 进度条配色状态（原版 workloadStatus 的 progressStatus）。 */
function workloadProgressStatus(input: {
  desired: number;
  phase: string;
  ready: number;
}): string {
  if (input.desired === 0) return '';
  if (input.phase === 'failed') return 'exception';
  if (input.phase === 'complete') return 'success';
  if (input.ready === 0) return 'exception';
  return 'warning';
}

/**
 * Deployment 的副本归一（原版 workloadStatus-DaTBzgG1.js 的 `N()`，非 DaemonSet/StatefulSet 分支）。
 */
export function workloadStatus(data: any): WorkloadStatus {
  const status = data?.status ?? {};
  const conditions = Array.isArray(status.conditions) ? status.conditions : [];
  const desired = num(data?.spec?.replicas);
  const ready = num(status.readyReplicas);
  const available = num(status.availableReplicas);
  const updated = num(status.updatedReplicas);
  const current = num(status.replicas);
  const failed = conditions.filter((item: any) => {
    if (!item || typeof item.type !== 'string') return false;
    if (item.type === 'ReplicaFailure') return item.status === 'True';
    if (item.type === 'Progressing') return item.status === 'False';
    return false;
  });
  const scaled = ready > desired || current > desired;
  const complete =
    ready >= desired && updated >= desired && available >= desired;
  const phase = workloadPhase({
    complete,
    desired,
    failed: failed.length,
    paused: data?.spec?.paused === true,
    scaled,
  });
  const progressPercent =
    desired <= 0 ? 0 : Math.min(100, Math.round((ready / desired) * 100));
  const progressStatus = workloadProgressStatus({ desired, phase, ready });
  return {
    available,
    current,
    desired,
    progressPercent,
    progressStatus,
    ready,
    updated,
  };
}

// ---------------------------------------------------------------------------
// Job 时长
// ---------------------------------------------------------------------------

/**
 * 时长文案（原版 `pe()`）：
 *   null ⇒ `--`；< 1s ⇒ `<1s`；否则拆成 天/时/分/秒（`1d2h3m`），
 *   秒只在已产出段数少于 2 时追加。
 */
export function formatDuration(ms: null | number): string {
  if (isNil(ms)) return '--';
  if (ms < 1000) return '<1s';
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (seconds > 0 && parts.length < 2) parts.push(`${seconds}s`);
  if (parts.length === 0) parts.push(`${total}s`);
  return parts.join('');
}

/**
 * Job 已运行时长（毫秒，原版 `ue()`）：
 *   终点取 `status.completionTime`，为空则取当前时间；无开始时间 ⇒ null；
 *   差值为负 ⇒ null。
 */
export function jobDurationMs(
  data: any,
  now: number = Date.now(),
): null | number {
  const start = data?.status?.startTime;
  if (!start) return null;
  const startMs = Date.parse(start);
  if (!Number.isFinite(startMs)) return null;
  const end = data?.status?.completionTime ?? new Date(now).toISOString();
  const endMs = Date.parse(end);
  if (!Number.isFinite(endMs)) return null;
  const diff = endMs - startMs;
  return diff >= 0 ? diff : null;
}

// ---------------------------------------------------------------------------
// Role / RoleBinding（RBAC）
// ---------------------------------------------------------------------------

/** Role 的动词优先级（原版 RoleExpandedRow 的 `T`）。 */
export const RBAC_VERB_ORDER = [
  'get',
  'list',
  'watch',
  'create',
  'update',
  'patch',
  'delete',
  'deletecollection',
  'use',
  'bind',
  'impersonate',
  'escalate',
];

/**
 * 动词排序（原版 `P()`）：按固定优先级排；未知动词按字母序排在后面。
 */
export function sortVerbs(verbs: string[]): string[] {
  return verbs.toSorted((a, b) => {
    const left = RBAC_VERB_ORDER.indexOf(a);
    const right = RBAC_VERB_ORDER.indexOf(b);
    if (left === -1 && right === -1) return a.localeCompare(b);
    if (left === -1) return 1;
    if (right === -1) return -1;
    return left - right;
  });
}

/** Role 的规则列表（扁平优先，回落 spec）。 */
export function roleRules(raw: any): any[] {
  const rules = flatValue(raw, 'rules');
  return Array.isArray(rules) ? rules : [];
}

/** 数组里有 `*` 通配符。 */
export function hasWildcard(list: unknown): boolean {
  return Array.isArray(list) && list.includes('*');
}

/** Role 的风险评估（原版 `$()`）：wildcard / many / normal。 */
export function roleRisk(raw: any): 'many' | 'normal' | 'wildcard' {
  const rules = roleRules(raw);
  const wildcard = rules.some(
    (rule) =>
      hasWildcard(rule?.apiGroups) ||
      hasWildcard(rule?.resources) ||
      hasWildcard(rule?.verbs) ||
      hasWildcard(rule?.resourceNames),
  );
  if (wildcard) return 'wildcard';
  if (rules.length >= 10) return 'many';
  return 'normal';
}

/** RoleBinding 的主体列表（扁平优先，回落 spec）。 */
export function roleBindingSubjects(raw: any): any[] {
  const subjects = flatValue(raw, 'subjects');
  return Array.isArray(subjects) ? subjects : [];
}

/** RoleBinding 的 roleRef（扁平优先，回落 spec）。 */
export function roleBindingRoleRef(raw: any): any {
  return flatValue(raw, 'roleRef');
}

/** RoleBinding 的安全评估（原版 `Q()`）。 */
export function roleBindingRisk(
  raw: any,
): 'anonymous' | 'authenticated' | 'normal' {
  const names = new Set(roleBindingSubjects(raw).map((item) => item?.name));
  if (names.has('system:anonymous') || names.has('system:unauthenticated')) {
    return 'anonymous';
  }
  if (names.has('system:authenticated')) return 'authenticated';
  return 'normal';
}

// ---------------------------------------------------------------------------
// StatefulSet 存储卷模板
// ---------------------------------------------------------------------------

/** 访问模式缩写（原版 `V()`）：ReadWrite ⇒ RW、ReadOnly ⇒ RO，逗号加空格连接。 */
export function abbreviateAccessModes(modes: unknown): string {
  if (!Array.isArray(modes) || modes.length === 0) return '-';
  return modes
    .map((mode) =>
      String(mode)
        .replace(/^ReadWrite/, 'RW')
        .replace(/^ReadOnly/, 'RO'),
    )
    .join(', ');
}

/** StatefulSet 的存储卷模板（只取有 metadata.name 的）。 */
export interface VolumeClaimTemplateRow {
  accessModes: string[];
  name: string;
  storage: any;
  storageClassName: any;
}

/** StatefulSet 的存储卷模板行（原版 `ee()`）。 */
export function volumeClaimTemplates(raw: any): VolumeClaimTemplateRow[] {
  const list = raw?.spec?.volumeClaimTemplates;
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && item.metadata?.name)
    .map((item) => ({
      accessModes: Array.isArray(item.spec?.accessModes)
        ? [...item.spec.accessModes]
        : [],
      name: String(item.metadata.name),
      storage: item.spec?.resources?.requests?.storage,
      storageClassName: item.spec?.storageClassName,
    }));
}

// ---------------------------------------------------------------------------
// NetworkPolicy
// ---------------------------------------------------------------------------

/** policyTypes（缺省按 `["Ingress"]` 处理，原版 `A()`）。 */
export function npPolicyTypes(raw: any): string[] {
  const types = raw?.spec?.policyTypes;
  if (!Array.isArray(types)) return ['Ingress'];
  return types.filter((type) => type === 'Ingress' || type === 'Egress');
}

/** 单个 peer ⇒ 文案（原版 `k()`）。 */
export function normalizePeer(peer: any): string {
  if (!peer || typeof peer !== 'object') return '';
  if (peer.ipBlock?.cidr) {
    const except =
      Array.isArray(peer.ipBlock.except) && peer.ipBlock.except.length > 0
        ? ` except ${peer.ipBlock.except.join(',')}`
        : '';
    return `ipBlock ${peer.ipBlock.cidr}${except}`;
  }
  const nsLabels = labelsText(peer.namespaceSelector?.matchLabels);
  const podLabels = labelsText(peer.podSelector?.matchLabels);
  const ns = peer.namespaceSelector ? `namespace ${nsLabels || '*'}` : '';
  const pod = peer.podSelector ? `pod ${podLabels || '*'}` : '';
  if (ns && pod) return `${ns} + ${pod}`;
  return ns || pod;
}

/** peer 列表 ⇒ 文案列表（原版 `v()`）。 */
export function normalizePeers(peers: unknown): string[] {
  if (!Array.isArray(peers) || peers.length === 0) return [];
  return peers.map((peer) => normalizePeer(peer)).filter(Boolean);
}

/** 端口列表 ⇒ `port[-endPort]/protocol`（原版 `$()`）。 */
export function normalizePorts(ports: unknown): string[] {
  if (!Array.isArray(ports) || ports.length === 0) return [];
  return ports
    .filter(
      (port) =>
        port &&
        port.port !== undefined &&
        port.port !== null &&
        port.port !== '',
    )
    .map(
      (port) =>
        `${port.port}${port.endPort ? `-${port.endPort}` : ''}/${port.protocol || 'TCP'}`,
    );
}

/** NetworkPolicy 的规则（原版 `R()`）。 */
export interface NpRule {
  peers: string[];
  ports: string[];
}

/** 入站规则（from）。 */
export function npIngressRules(raw: any): NpRule[] {
  const list = Array.isArray(raw?.spec?.ingress) ? raw.spec.ingress : [];
  return list.map((rule: any) => ({
    peers: normalizePeers(rule?.from),
    ports: normalizePorts(rule?.ports),
  }));
}

/** 出站规则（to）。 */
export function npEgressRules(raw: any): NpRule[] {
  const list = Array.isArray(raw?.spec?.egress) ? raw.spec.egress : [];
  return list.map((rule: any) => ({
    peers: normalizePeers(rule?.to),
    ports: normalizePorts(rule?.ports),
  }));
}

/** 允许的端口集合（原版 `V()`：入站 + 出站去重）。 */
export function npAllowedPorts(raw: any): string[] {
  const all = [
    ...(Array.isArray(raw?.spec?.ingress) ? raw.spec.ingress : []),
    ...(Array.isArray(raw?.spec?.egress) ? raw.spec.egress : []),
  ];
  const set = new Set<string>();
  for (const rule of all) {
    for (const port of Array.isArray(rule?.ports) ? rule.ports : []) {
      if (!port) continue;
      if (port.port === undefined || port.port === null || port.port === '')
        continue;
      set.add(`${port.port}/${port.protocol || 'TCP'}`);
    }
  }
  return [...set];
}

/** podSelector 的完整描述（原版 `q()`：matchLabels + matchExpressions）。 */
export function npSelectorDetail(raw: any): string[] {
  const selector = raw?.spec?.podSelector;
  if (!selector) return [];
  const out = labelsList(selector.matchLabels);
  const expressions = selector.matchExpressions;
  if (Array.isArray(expressions)) {
    for (const expression of expressions) {
      if (!expression || !expression.key) continue;
      const values = Array.isArray(expression.values)
        ? expression.values.join(',')
        : '';
      out.push(
        values
          ? `${expression.key} ${expression.operator} [${values}]`
          : `${expression.key} ${expression.operator}`,
      );
    }
  }
  return out;
}

/** podSelector 存在但没设任何条件 ⇒ 作用于全部容器组（原版 `_()`）。 */
export function npSelectorIsAll(raw: any): boolean {
  const selector = raw?.spec?.podSelector;
  if (!selector) return false;
  const hasLabels = Object.keys(plainObject(selector.matchLabels)).length > 0;
  const hasExpressions =
    Array.isArray(selector.matchExpressions) &&
    selector.matchExpressions.length > 0;
  return !hasLabels && !hasExpressions;
}

// ---------------------------------------------------------------------------
// CRD
// ---------------------------------------------------------------------------

/** CRD 的版本列表。 */
export function crdVersions(raw: any): any[] {
  const versions = raw?.spec?.versions;
  return Array.isArray(versions) ? versions : [];
}

/** CRD 的自定义列（原版 `Z()`：取 storage / served 版本的 columns，否则 spec 级）。 */
export function crdPrinterColumns(raw: any): any[] {
  const versions = crdVersions(raw);
  const picked =
    versions.find((version) => version?.storage === true) ??
    versions.find((version) => version?.served === true);
  let columns = picked?.additionalPrinterColumns;
  if (!Array.isArray(columns) || columns.length === 0) {
    columns = raw?.spec?.additionalPrinterColumns;
  }
  return Array.isArray(columns) ? columns : [];
}

export interface CrdDiagnosis {
  level: 'danger' | 'info' | 'normal' | 'warning';
  message: string;
  title: string;
}

/**
 * CRD 状态诊断（原版 `te()`）：
 *   无 conditions ⇒ 无状态条件；Established 非 True ⇒ 未建立；
 *   NamesAccepted 非 True ⇒ 名称未被接受；Terminating=True ⇒ 终止中；
 *   NonStructuralSchema=True ⇒ 非结构化 Schema；否则已建立。
 */
export function crdDiagnosis(raw: any): CrdDiagnosis {
  const conditions = Array.isArray(raw?.status?.conditions)
    ? raw.status.conditions
    : [];
  const find = (type: string) =>
    conditions.find((item: any) => item?.type === type);
  if (conditions.length === 0) {
    return { level: 'info', message: '', title: '无状态条件' };
  }
  const established = find('Established');
  if (established && established.status !== 'True') {
    return {
      level: 'danger',
      message: established.message || established.reason || '',
      title: '未建立',
    };
  }
  const namesAccepted = find('NamesAccepted');
  if (namesAccepted && namesAccepted.status !== 'True') {
    return {
      level: 'danger',
      message: namesAccepted.message || namesAccepted.reason || '',
      title: '名称未被接受',
    };
  }
  const terminating = find('Terminating');
  if (terminating?.status === 'True') {
    return {
      level: 'warning',
      message: terminating.message || '',
      title: '终止中',
    };
  }
  const nonStructural = find('NonStructuralSchema');
  if (nonStructural?.status === 'True') {
    return {
      level: 'warning',
      message: nonStructural.message || '',
      title: '非结构化 Schema',
    };
  }
  return { level: 'normal', message: '', title: '已建立' };
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export interface ServicePortRow {
  name: string;
  nodePort?: number;
  port: any;
  protocol: string;
  targetPort: any;
  text: string;
}

/** Service 的端口归一（原版 serviceFormat-CUW-yFP7.js 的 `P()`）。 */
export function servicePorts(raw: any): ServicePortRow[] {
  const ports = raw?.spec?.ports;
  if (!Array.isArray(ports) || ports.length === 0) return [];
  return ports.map((item) => {
    const protocol = item?.protocol || 'TCP';
    const targetPort = item?.targetPort ?? '-';
    const port = item?.port ?? '-';
    const row: ServicePortRow = {
      name: item?.name || '',
      port,
      protocol,
      targetPort,
      text: `${port}→${targetPort}/${protocol}`,
    };
    if (!isNil(item?.nodePort)) {
      row.nodePort = item.nodePort;
      row.text += ` [${item.nodePort}]`;
    }
    return row;
  });
}

/** Service 的 selector ⇒ `k=v` 列表。 */
export function serviceSelectorList(raw: any): string[] {
  const selector = raw?.spec?.selector;
  if (!selector || typeof selector !== 'object') return [];
  return Object.entries(selector).map(([key, value]) => `${key}=${value}`);
}

/** Service 的负载均衡入口。 */
export function serviceLoadBalancer(raw: any): string[] {
  const list = raw?.status?.loadBalancer?.ingress;
  if (!Array.isArray(list)) return [];
  return list.map((item) => item?.ip || item?.hostname || '-');
}

// ---------------------------------------------------------------------------
// Ingress
// ---------------------------------------------------------------------------

/** Ingress 的路由规则。 */
export function ingressRules(raw: any): any[] {
  const rules = raw?.spec?.rules;
  return Array.isArray(rules) ? rules : [];
}

export interface IngressPathRow {
  backend: string;
  path: string;
  pathType: string;
}

/** 后端格式化（原版 `T()`）：service ⇒ `name:port`，resource ⇒ `kind:name`，否则 `-`。 */
export function ingressBackend(path: any): string {
  const service = path?.backend?.service;
  if (service) {
    const port = service?.port?.number || service?.port?.name || '';
    return `${service.name}:${port}`;
  }
  const resource = path?.backend?.resource;
  return resource ? `${resource.kind}:${resource.name}` : '-';
}

/** 单条规则的路径表行。 */
export function ingressPaths(rule: any): IngressPathRow[] {
  const paths = Array.isArray(rule?.http?.paths) ? rule.http.paths : [];
  return paths.map((path: any) => ({
    backend: ingressBackend(path),
    path: path?.path || '/',
    pathType: path?.pathType || '',
  }));
}

/** PathType ⇒ el-tag 的 type（原版 `G()`）。 */
export function ingressPathTypeTone(pathType: string): string {
  if (pathType === 'Exact') return 'primary';
  if (pathType === 'Prefix') return 'success';
  return 'info';
}

/** Ingress 的 TLS 列表。 */
export function ingressTls(raw: any): any[] {
  const tls = raw?.spec?.tls;
  return Array.isArray(tls) ? tls : [];
}

/** Ingress 的入口地址。 */
export function ingressAddresses(raw: any): string[] {
  const list = raw?.status?.loadBalancer?.ingress;
  if (!Array.isArray(list)) return [];
  return list.map((item) => item?.ip || item?.hostname || '').filter(Boolean);
}

// ---------------------------------------------------------------------------
// ServiceAccount
// ---------------------------------------------------------------------------

/** SA 的引用的 Secret 名称。 */
export function saSecretNames(raw: any): string[] {
  const secrets = raw?.secrets;
  if (!Array.isArray(secrets)) return [];
  return secrets.map((item) => item?.name).filter(Boolean);
}

/** SA 的镜像拉取 Secret 名称。 */
export function saImagePullSecretNames(raw: any): string[] {
  const secrets = raw?.imagePullSecrets;
  if (!Array.isArray(secrets)) return [];
  return secrets.map((item) => item?.name).filter(Boolean);
}

/** SA 是否自动挂载 Token（`automountServiceAccountToken !== false`）。 */
export function saAutoMount(raw: any): boolean {
  return raw?.automountServiceAccountToken !== false;
}

/**
 * K8s 版本比较（去 `v` 前缀，按点分数字逐段比）。
 *   缺版本 ⇒ 按 >= 1.24 处理（规格 §8）。
 */
export function compareVersions(left: string, right: string): number {
  const a = left.replace(/^v/, '').split('.');
  const b = right.replace(/^v/, '').split('.');
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = Number.parseInt(a[i] ?? '0', 10) || 0;
    const y = Number.parseInt(b[i] ?? '0', 10) || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/** 集群版本是否 >= 1.24（缺版本按 >= 1.24 处理）。 */
export function isK8sAtLeast124(version: string | undefined): boolean {
  if (!version) return true;
  try {
    return compareVersions(version, '1.24') >= 0;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// HPA
// ---------------------------------------------------------------------------

/** HPA 的伸缩条件类型 ⇒ 中文名（原版 Condition-CTJjti6X.js 的 `k()`）。 */
export const HPA_CONDITION_LABELS: Record<string, string> = {
  AbleToScale: '能够伸缩',
  ScalingActive: '激活伸缩',
  ScalingLimited: '范围合适',
};

/** 伸缩条件的图标态（原版 `h()`）。 */
export function hpaConditionTone(
  condition: any,
): 'failed' | 'success' | 'unknown' {
  const status = condition?.status;
  if (condition?.type === 'ScalingLimited') {
    if (status === 'True') return 'unknown';
    if (status === 'False') return 'success';
    return 'unknown';
  }
  if (status === 'True') return 'success';
  if (status === 'False') return 'failed';
  return 'unknown';
}

/** 伸缩条件类型的中文名（未知类型原样显示）。 */
export function hpaConditionLabel(condition: any): string {
  const type = condition?.type;
  if (!type) return '-';
  return HPA_CONDITION_LABELS[type] ?? type;
}

/** HPA 的指标类型 ⇒ 英文标签（原版 hpaMetrics 的 `b()`）。 */
export function hpaMetricTypeLabel(type: string): string {
  switch (type) {
    case 'ContainerResource': {
      return 'Container Resource';
    }
    case 'External': {
      return 'External';
    }
    case 'Object': {
      return 'Object';
    }
    case 'Pods': {
      return 'Pods';
    }
    case 'Resource': {
      return 'Resource';
    }
    default: {
      return type || '-';
    }
  }
}

/** HPA 的指标名标签（原版 hpaMetrics 的 `P()`）。 */
export function hpaMetricNameLabel(name: string): string {
  if (name === 'cpu') return 'CPU';
  if (name === 'memory') return 'Mem';
  return name;
}

export interface HpaMetricRow {
  current: string;
  currentPercent: null | number;
  index: number;
  name: string;
  target: string;
  targetPercent: null | number;
  type: string;
}

/** 指标值格式化（原版 hpaMetrics 的 `d()`）。 */
export function hpaMetricValue(value: unknown, type: string): string {
  if (isNil(value)) return '-';
  if (type === 'Utilization') return `${value}%`;
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return value.replaceAll(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  return `${value}`;
}

/**
 * 取指标目标值（原版 `f(e,i)`）。
 *
 * @param fallbackType 目标对象自身没写 type 时的兜底（原版在格式化 status.current 时
 *                     传入目标的 type，避免「当前值不知道自己是百分比」）。
 */
function hpaTargetOf(
  target: any,
  fallbackType = '',
): undefined | { raw: any; type: string } {
  if (!target) return undefined;
  const type = target.type || fallbackType || '';
  let raw = target.value;
  if (type === 'Utilization') raw = target.averageUtilization;
  else if (type === 'AverageValue') raw = target.averageValue;
  if (isNil(raw))
    raw = target.averageUtilization ?? target.averageValue ?? target.value;
  if (isNil(raw)) return undefined;
  // 原版：type 缺省时按 AverageValue 解释。
  return { raw, type: type || 'AverageValue' };
}

/**
 * 指标的目标/当前值所在对象（原版 hpaMetrics 的 `p(e,i)`）。
 *
 * ⚠️ 关键：target / current 都挂在 **`metric.<typeKey>`** 下面，不是 `metric.target`：
 *   Resource          → metric.resource.target / .current
 *   ContainerResource → metric.containerResource.*
 *   Pods              → metric.pods.*（指标名在 .metric.name）
 *   External / Object → metric.external.* / metric.object.*（指标名在 .metric.name）
 * 之前这里取的是 `metric.target`（undefined）⇒ 指标表恒为空
 * （实测 20 环境 HPA 显示「未配置指标」，原版显示 CPU 75% / 9%）。
 */
function hpaMetricRef(
  metric: any,
  side: 'spec' | 'status',
): undefined | { identity: string; key: string; name: string; source: any } {
  const pick = (holder: any) =>
    side === 'spec' ? holder?.target : holder?.current;
  switch (metric?.type) {
    case 'ContainerResource': {
      const holder = metric.containerResource;
      if (!holder?.name) return undefined;
      return {
        identity: `containerResource:${holder.name}/${holder.container ?? ''}`,
        key: 'containerResource',
        name: String(holder.name),
        source: pick(holder),
      };
    }
    case 'External': {
      const holder = metric.external;
      const name = holder?.metric?.name;
      if (!name) return undefined;
      return {
        identity: `external:${name}`,
        key: 'external',
        name: String(name),
        source: pick(holder),
      };
    }
    case 'Object': {
      const holder = metric.object;
      const name = holder?.metric?.name;
      if (!name) return undefined;
      return {
        identity: `object:${name}`,
        key: 'object',
        name: String(name),
        source: pick(holder),
      };
    }
    case 'Pods': {
      const holder = metric.pods;
      const name = holder?.metric?.name;
      if (!name) return undefined;
      return {
        identity: `pods:${name}`,
        key: 'pods',
        name: String(name),
        source: pick(holder),
      };
    }
    case 'Resource': {
      const holder = metric.resource;
      if (!holder?.name) return undefined;
      return {
        identity: `resource:${holder.name}`,
        key: 'resource',
        name: String(holder.name),
        source: pick(holder),
      };
    }
    default: {
      return undefined;
    }
  }
}

/**
 * HPA 的指标表行（原版 hpaMetrics-HrkrTta3.js 的 `v()`）。
 *   autoscaling/v1 只认 targetCPUUtilizationPercentage；v2 走 spec.metrics + status.currentMetrics。
 */
export function hpaMetrics(raw: any): HpaMetricRow[] {
  if (!raw || !raw.spec) return [];
  const out: HpaMetricRow[] = [];
  if (
    typeof raw.apiVersion === 'string' &&
    raw.apiVersion.startsWith('autoscaling/v1')
  ) {
    const target = raw.spec.targetCPUUtilizationPercentage;
    if (isNil(target)) return out;
    const current = raw.status?.currentCPUUtilizationPercentage;
    out.push({
      current: isNil(current) ? '-' : `${current}%`,
      currentPercent: isNil(current) ? null : Number(current),
      index: -1,
      name: 'cpu',
      target: `${target}%`,
      targetPercent: Number(target),
      type: 'Resource',
    });
    return out;
  }
  const statusRefs = (
    Array.isArray(raw.status?.currentMetrics) ? raw.status.currentMetrics : []
  )
    .map((item: any) => hpaMetricRef(item, 'status'))
    .filter(Boolean);
  const specMetrics = Array.isArray(raw.spec.metrics) ? raw.spec.metrics : [];
  for (const [index, metric] of specMetrics.entries()) {
    if (!metric) continue;
    const ref = hpaMetricRef(metric, 'spec');
    if (!ref) continue;
    const target = hpaTargetOf(ref.source);
    if (!target) continue;
    const hit = statusRefs.find((item: any) => item.identity === ref.identity);
    // 当前值的类型缺省时沿用目标的类型（原版 `f(l.current, o.type)`）。
    const current = hit ? hpaTargetOf(hit.source, target.type) : undefined;
    const targetPercent =
      target.type === 'Utilization' && Number.isFinite(Number(target.raw))
        ? Number(target.raw)
        : null;
    const currentPercent =
      current &&
      current.type === 'Utilization' &&
      Number.isFinite(Number(current.raw))
        ? Number(current.raw)
        : null;
    out.push({
      current: current ? hpaMetricValue(current.raw, current.type) : '-',
      currentPercent,
      index,
      name: ref.name,
      target: hpaMetricValue(target.raw, target.type),
      targetPercent,
      type: metric.type,
    });
  }
  return out;
}
