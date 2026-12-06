/**
 * 「从表单创建」资源的对象构建与校验（纯函数，可单测）。
 *
 * 覆盖 StatefulSet / DaemonSet / Job / CronJob / Service / ConfigMap 六类，
 * 字段、页签、默认值与文案的真相源是原版 Kuboard v4.3.7.1 构建产物 + prod-home 实测：
 *
 *   · StatefulSetSpec-08KttrEG.js / zh-C-ii66SG.js
 *   · DaemonSetSpec.vue_*.js / zh-4M8PlB3f.js
 *   · Job-BR1UJKON.js / CronJob-BsHUx7T2.js / zh-CeziqUSn.js
 *   · Service-uBKCeRBR.js / zh-CX6afaZK.js
 *   · index-CUEIdNKZ.js（ConfigMap 创建页）
 *
 * 约定：空值不写进对象（原版表单「收起即不写」的语义），
 * 只有 apiserver 必填的字段才恒写（如 Job 的 spec.template.spec.restartPolicy）。
 */

export type WorkloadKind =
  | 'cronjobs'
  | 'daemonsets'
  | 'deployments'
  | 'jobs'
  | 'statefulsets';

export interface KvRow {
  key: string;
  value: string;
}

export interface ContainerInput {
  image: string;
  imagePullPolicy: 'Always' | 'IfNotPresent' | 'Never';
  imagePullSecret: string;
  kind: 'init' | 'work';
  name: string;
}

export interface WorkloadState {
  activeDeadlineSeconds: number | undefined;
  annotations: KvRow[];
  backoffLimit: number | undefined;
  /** 完成模式：只有 Indexed 才写进 spec（默认 NonIndexed 是 apiserver 缺省值）。 */
  completionMode: 'Indexed' | 'NonIndexed';
  completions: number | undefined;
  concurrencyPolicy: 'Allow' | 'Forbid' | 'Replace' | undefined;
  containers: ContainerInput[];
  deadlineOn: boolean;
  /** DaemonSet 的「最大不可用」（数字，与原版一致）。 */
  dsMaxUnavailable: number;
  failedJobsHistoryLimit: number | undefined;
  /** CronJob 内嵌 Job 模板的 metadata.labels。 */
  jobLabels: KvRow[];
  jobRestartPolicy: 'Never' | 'OnFailure';
  kind: WorkloadKind;
  labels: KvRow[];
  maxSurge: string;
  maxUnavailable: string;
  minReadyOn: boolean;
  minReadySeconds: number;
  name: string;
  namespace: string;
  parallelism: number | undefined;
  partition: number;
  paused: boolean;
  podAnnotationRows: KvRow[];
  podLabelRows: KvRow[];
  podManagementPolicy: 'OrderedReady' | 'Parallel';
  progressDeadlineSeconds: number;
  replicas: number;
  revisionHistoryLimit: number;
  revisionHistoryOn: boolean;
  schedule: string;
  selectorKeepMeta: boolean;
  selectorRows: KvRow[];
  selectorSyncTemplate: boolean;
  serviceName: string;
  startingDeadlineSeconds: number | undefined;
  strategyOn: boolean;
  strategyType: 'Recreate' | 'RollingUpdate';
  successfulJobsHistoryLimit: number | undefined;
  suspend: boolean;
  ttlSecondsAfterFinished: number | undefined;
  /** StatefulSet / DaemonSet 的更新策略类型。 */
  updateType: 'OnDelete' | 'RollingUpdate';
}

export const WORKLOAD_KIND_NAMES: Record<WorkloadKind, string> = {
  cronjobs: 'CronJob',
  daemonsets: 'DaemonSet',
  deployments: 'Deployment',
  jobs: 'Job',
  statefulsets: 'StatefulSet',
};

export const WORKLOAD_TITLES: Record<WorkloadKind, string> = {
  cronjobs: '新增定时任务',
  daemonsets: '新增守护进程集',
  deployments: '新增部署',
  jobs: '新增任务',
  statefulsets: '新增有状态副本集',
};

export const WORKLOAD_SPEC_TABS: Record<WorkloadKind, string> = {
  cronjobs: '定时调度',
  daemonsets: '守护进程集规格',
  deployments: '部署策略',
  jobs: '任务信息',
  statefulsets: '副本集规格',
};

export function kvToMap(rows: KvRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const key = (row.key ?? '').trim();
    if (key) out[key] = row.value ?? '';
  }
  return out;
}

export function isDns1123Subdomain(value: string): boolean {
  if (!value || value.length > 253) return false;
  return /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/.test(value);
}

export function isDns1123Label(value: string): boolean {
  if (!value || value.length > 63) return false;
  return /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(value);
}

export function apiVersionOf(apiGroup: string, version: string): string {
  return apiGroup ? `${apiGroup}/${version}` : version;
}

/** 标签选择器：勾选「始终与 metadata.labels 一致」时取 metadata.labels。 */
export function selectorOf(state: WorkloadState): Record<string, string> {
  return state.selectorKeepMeta
    ? kvToMap(state.labels)
    : kvToMap(state.selectorRows);
}

function containerSpec(container: ContainerInput) {
  return {
    image: container.image.trim(),
    imagePullPolicy: container.imagePullPolicy,
    name: container.name.trim(),
  };
}

/** 容器组模板（五类工作负载共用；Job/CronJob 由调用方补 restartPolicy）。 */
export function buildPodTemplate(state: WorkloadState): Record<string, any> {
  const selector = selectorOf(state);
  const podLabels = state.selectorSyncTemplate
    ? { ...selector }
    : kvToMap(state.podLabelRows);
  const podAnnotations = kvToMap(state.podAnnotationRows);
  const work = state.containers
    .filter((container) => container.kind === 'work')
    .map((container) => containerSpec(container));
  const init = state.containers
    .filter((container) => container.kind === 'init')
    .map((container) => containerSpec(container));
  const pullSecrets = [
    ...new Set(
      state.containers
        .map((container) => container.imagePullSecret.trim())
        .filter(Boolean),
    ),
  ];

  const podSpec: Record<string, any> = { containers: work };
  if (init.length > 0) podSpec.initContainers = init;
  if (pullSecrets.length > 0) {
    podSpec.imagePullSecrets = pullSecrets.map((name) => ({ name }));
  }

  return {
    metadata: {
      labels: podLabels,
      ...(Object.keys(podAnnotations).length > 0
        ? { annotations: podAnnotations }
        : {}),
    },
    spec: podSpec,
  };
}

function deploymentSpec(state: WorkloadState): Record<string, any> {
  const spec: Record<string, any> = {
    replicas: state.replicas,
    selector: { matchLabels: selectorOf(state) },
    template: buildPodTemplate(state),
  };
  if (state.strategyOn) {
    spec.strategy =
      state.strategyType === 'Recreate'
        ? { type: 'Recreate' }
        : {
            type: 'RollingUpdate',
            rollingUpdate: {
              maxSurge: state.maxSurge,
              maxUnavailable: state.maxUnavailable,
            },
          };
  }
  if (state.revisionHistoryOn) {
    spec.revisionHistoryLimit = state.revisionHistoryLimit;
  }
  if (state.minReadyOn) spec.minReadySeconds = state.minReadySeconds;
  if (state.deadlineOn) {
    spec.progressDeadlineSeconds = state.progressDeadlineSeconds;
  }
  if (state.paused) spec.paused = true;
  return spec;
}

function statefulSetSpec(state: WorkloadState): Record<string, any> {
  return {
    replicas: state.replicas,
    selector: { matchLabels: selectorOf(state) },
    serviceName: state.serviceName.trim(),
    podManagementPolicy: state.podManagementPolicy,
    revisionHistoryLimit: state.revisionHistoryLimit,
    updateStrategy:
      state.updateType === 'OnDelete'
        ? { type: 'OnDelete' }
        : {
            type: 'RollingUpdate',
            rollingUpdate: { partition: state.partition },
          },
    minReadySeconds: state.minReadySeconds,
    template: buildPodTemplate(state),
  };
}

function daemonSetSpec(state: WorkloadState): Record<string, any> {
  return {
    selector: { matchLabels: selectorOf(state) },
    updateStrategy:
      state.updateType === 'OnDelete'
        ? { type: 'OnDelete' }
        : {
            type: 'RollingUpdate',
            rollingUpdate: { maxUnavailable: state.dsMaxUnavailable },
          },
    revisionHistoryLimit: state.revisionHistoryLimit,
    minReadySeconds: state.minReadySeconds,
    template: buildPodTemplate(state),
  };
}

/**
 * Job 规格（Job 与 CronJob.spec.jobTemplate 共用）。
 * 注意：restartPolicy 写进容器组模板，而不是 Job.spec 顶层。
 */
function jobSpecFrom(
  state: WorkloadState,
  template: Record<string, any>,
): Record<string, any> {
  template.spec.restartPolicy = state.jobRestartPolicy;
  const spec: Record<string, any> = { template };
  if (state.completions !== undefined) spec.completions = state.completions;
  if (state.parallelism !== undefined) spec.parallelism = state.parallelism;
  if (state.backoffLimit !== undefined) spec.backoffLimit = state.backoffLimit;
  if (state.activeDeadlineSeconds !== undefined) {
    spec.activeDeadlineSeconds = state.activeDeadlineSeconds;
  }
  if (state.ttlSecondsAfterFinished !== undefined) {
    spec.ttlSecondsAfterFinished = state.ttlSecondsAfterFinished;
  }
  if (state.completionMode === 'Indexed') spec.completionMode = 'Indexed';
  return spec;
}

function cronJobSpec(state: WorkloadState): Record<string, any> {
  const jobTemplate: Record<string, any> = {
    metadata: { labels: kvToMap(state.jobLabels) },
    spec: jobSpecFrom(state, buildPodTemplate(state)),
  };
  const spec: Record<string, any> = {
    schedule: state.schedule.trim(),
    jobTemplate,
  };
  if (state.suspend) spec.suspend = true;
  if (state.startingDeadlineSeconds !== undefined) {
    spec.startingDeadlineSeconds = state.startingDeadlineSeconds;
  }
  if (state.concurrencyPolicy) {
    spec.concurrencyPolicy = state.concurrencyPolicy;
  }
  if (state.successfulJobsHistoryLimit !== undefined) {
    spec.successfulJobsHistoryLimit = state.successfulJobsHistoryLimit;
  }
  if (state.failedJobsHistoryLimit !== undefined) {
    spec.failedJobsHistoryLimit = state.failedJobsHistoryLimit;
  }
  return spec;
}

export function buildWorkloadObject(
  state: WorkloadState,
  apiGroup: string,
  version: string,
): Record<string, any> {
  let spec: Record<string, any>;
  switch (state.kind) {
    case 'daemonsets': {
      spec = daemonSetSpec(state);
      break;
    }
    case 'deployments': {
      spec = deploymentSpec(state);
      break;
    }
    case 'jobs': {
      spec = jobSpecFrom(state, buildPodTemplate(state));
      break;
    }
    case 'statefulsets': {
      spec = statefulSetSpec(state);
      break;
    }
    default: {
      spec = cronJobSpec(state);
    }
  }

  const labels = kvToMap(state.labels);
  const annotations = kvToMap(state.annotations);
  return {
    apiVersion: apiVersionOf(apiGroup, version),
    kind: WORKLOAD_KIND_NAMES[state.kind],
    metadata: {
      name: state.name.trim(),
      ...(state.namespace ? { namespace: state.namespace } : {}),
      labels,
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
    },
    spec,
  };
}

export function validateWorkload(state: WorkloadState): null | string {
  const name = state.name.trim();
  if (!name) return '请填写名称';
  if (!isDns1123Subdomain(name)) {
    return '名称需符合 DNS-1123（小写字母/数字/中划线/点，长度 ≤ 253）';
  }
  const work = state.containers.filter((c) => c.kind === 'work');
  if (work.length === 0) return '至少添加一个工作容器';
  for (const container of state.containers) {
    const containerName = (container.name ?? '').trim();
    if (!containerName) return '容器名称不能为空';
    if (!isDns1123Label(containerName)) {
      return `容器名称 ${containerName} 需符合 DNS-1123`;
    }
    if (!(container.image ?? '').trim()) {
      return `容器 ${containerName} 的镜像标签不能为空`;
    }
  }

  if (state.kind === 'jobs' || state.kind === 'cronjobs') {
    if (state.completionMode === 'Indexed' && state.completions === undefined) {
      return 'Indexed 完成模式要求必须填写「成功容器组数」（completions）';
    }
    if (state.kind === 'cronjobs') {
      const schedule = state.schedule.trim();
      if (!schedule) return '请填写 Cron 表达式';
      if (schedule.split(/\s+/).length !== 5) {
        return 'Cron 表达式需为 5 段（分 时 日 月 周）';
      }
    }
  } else {
    const selector = selectorOf(state);
    if (Object.keys(selector).length === 0) {
      return '标签选择器不能为空（或勾选「始终与 .metadata.labels 保持一致」并填写标签）';
    }
  }

  if (state.kind === 'statefulsets' && !state.serviceName.trim()) {
    return '请选择服务名（有状态副本集必须指向一个无头服务）';
  }
  return null;
}

/* ============================== Service ============================== */

export type ServiceType =
  | 'ClusterIP'
  | 'ExternalName'
  | 'LoadBalancer'
  | 'NodePort';

export interface PortRow {
  appProtocol: string;
  name: string;
  nodePort: number | string;
  port: number;
  protocol: 'SCTP' | 'TCP' | 'UDP';
  targetPort: number | string;
}

export interface ServiceState {
  allocateLoadBalancerNodePorts: boolean;
  annotations: KvRow[];
  externalName: string;
  externalTrafficPolicy: '' | 'Cluster' | 'Local';
  externalIPs: string;
  headless: boolean;
  healthCheckNodePort: number | undefined;
  internalTrafficPolicy: '' | 'Cluster' | 'Local';
  ipFamilyPolicy: '' | 'PreferDualStack' | 'RequireDualStack' | 'SingleStack';
  labels: KvRow[];
  loadBalancerClass: string;
  loadBalancerIP: string;
  loadBalancerSourceRanges: string;
  name: string;
  namespace: string;
  ports: PortRow[];
  publishNotReadyAddresses: boolean;
  selectorRows: KvRow[];
  sessionAffinity: 'ClientIP' | 'None';
  sessionAffinityTimeoutSeconds: number | undefined;
  trafficDistribution: '' | 'PreferClose' | 'PreferSameNode' | 'PreferSameZone';
  type: ServiceType;
}

function toPortValue(value: number | string): number | string {
  const text = String(value ?? '').trim();
  return /^\d+$/.test(text) ? Number(text) : text;
}

function portSpec(port: PortRow): Record<string, any> {
  const out: Record<string, any> = {
    port: Number(port.port),
    protocol: port.protocol,
    targetPort: toPortValue(port.targetPort),
  };
  if ((port.name ?? '').trim()) out.name = port.name.trim();
  if (port.nodePort !== undefined && port.nodePort !== '') {
    out.nodePort = Number(port.nodePort);
  }
  if ((port.appProtocol ?? '').trim()) {
    out.appProtocol = port.appProtocol.trim();
  }
  return out;
}

function splitLines(value: string): string[] {
  return (value ?? '')
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function buildServiceObject(state: ServiceState): Record<string, any> {
  const labels = kvToMap(state.labels);
  const annotations = kvToMap(state.annotations);
  const selector = kvToMap(state.selectorRows);
  const type = state.headless ? 'ClusterIP' : state.type;

  const spec: Record<string, any> = {
    type,
    ports: state.ports.map((port) => portSpec(port)),
  };
  if (state.headless) spec.clusterIP = 'None';
  if (Object.keys(selector).length > 0) spec.selector = selector;
  if (state.type === 'ExternalName') {
    spec.externalName = state.externalName.trim();
  }
  if (state.sessionAffinity === 'ClientIP') {
    spec.sessionAffinity = 'ClientIP';
    if (state.sessionAffinityTimeoutSeconds !== undefined) {
      spec.sessionAffinityConfig = {
        clientIP: { timeoutSeconds: state.sessionAffinityTimeoutSeconds },
      };
    }
  }
  if (state.externalTrafficPolicy) {
    spec.externalTrafficPolicy = state.externalTrafficPolicy;
  }
  if (state.internalTrafficPolicy) {
    spec.internalTrafficPolicy = state.internalTrafficPolicy;
  }
  if (state.publishNotReadyAddresses) {
    spec.publishNotReadyAddresses = true;
  }
  const externalIPs = splitLines(state.externalIPs);
  if (externalIPs.length > 0) spec.externalIPs = externalIPs;
  if (state.ipFamilyPolicy) spec.ipFamilyPolicy = state.ipFamilyPolicy;
  if (state.trafficDistribution) {
    spec.trafficDistribution = state.trafficDistribution;
  }
  if (state.type === 'LoadBalancer') {
    if (state.loadBalancerIP.trim()) {
      spec.loadBalancerIP = state.loadBalancerIP.trim();
    }
    const ranges = splitLines(state.loadBalancerSourceRanges);
    if (ranges.length > 0) spec.loadBalancerSourceRanges = ranges;
    if (state.loadBalancerClass.trim()) {
      spec.loadBalancerClass = state.loadBalancerClass.trim();
    }
    if (!state.allocateLoadBalancerNodePorts) {
      spec.allocateLoadBalancerNodePorts = false;
    }
    if (state.healthCheckNodePort !== undefined) {
      spec.healthCheckNodePort = state.healthCheckNodePort;
    }
  }

  return {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: state.name.trim(),
      ...(state.namespace ? { namespace: state.namespace } : {}),
      labels,
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
    },
    spec,
  };
}

export function validateService(state: ServiceState): null | string {
  const name = state.name.trim();
  if (!name) return '请填写名称';
  if (!isDns1123Subdomain(name)) {
    return '名称需符合 DNS-1123（小写字母/数字/中划线/点，长度 ≤ 253）';
  }
  if (state.type === 'ExternalName' && !state.externalName.trim()) {
    return '请填写外部名称';
  }
  if (state.ports.length === 0) return '请至少添加一个端口';
  const seen = new Set<string>();
  for (const port of state.ports) {
    const portNumber = Number(port.port);
    if (
      !Number.isInteger(portNumber) ||
      portNumber < 1 ||
      portNumber > 65_535
    ) {
      return '端口号必须在 1-65535 之间';
    }
    if (String(port.targetPort ?? '').trim() === '') {
      return '请填写目标端口';
    }
    const target = String(port.targetPort).trim();
    if (!/^\d+$/.test(target) && !isDns1123Label(target)) {
      return '目标端口必须是 1-65535 的端口号，或合法的命名端口';
    }
    if ((port.name ?? '').trim() && !isDns1123Label(port.name.trim())) {
      return '端口名不合法（最多 63 位，小写字母、数字和中划线）';
    }
    const signature = `${portNumber}/${port.protocol}`;
    if (seen.has(signature)) {
      return '相同的端口号与协议组合不能重复';
    }
    seen.add(signature);
  }
  return null;
}

/* ============================== ConfigMap ============================== */

export interface ConfigMapState {
  annotations: KvRow[];
  entries: KvRow[];
  immutable: boolean;
  labels: KvRow[];
  name: string;
  namespace: string;
}

export function buildConfigMapObject(
  state: ConfigMapState,
): Record<string, any> {
  const labels = kvToMap(state.labels);
  const annotations = kvToMap(state.annotations);
  return {
    apiVersion: 'v1',
    kind: 'ConfigMap',
    metadata: {
      name: state.name.trim(),
      ...(state.namespace ? { namespace: state.namespace } : {}),
      labels,
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
      ...(state.immutable ? { immutable: true } : {}),
    },
    data: kvToMap(state.entries),
  };
}

export function validateConfigMap(state: ConfigMapState): null | string {
  const name = state.name.trim();
  if (!name) return '请填写名称';
  if (!isDns1123Subdomain(name)) {
    return '名称需符合 DNS-1123（小写字母/数字/中划线/点，长度 ≤ 253）';
  }
  const keys = new Set<string>();
  for (const entry of state.entries) {
    const key = (entry.key ?? '').trim();
    if (!key) continue;
    if (keys.has(key)) return `条目键重复：${key}`;
    keys.add(key);
  }
  return null;
}
