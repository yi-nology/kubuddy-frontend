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

export interface VolumeMountInput {
  mountPath: string;
  /** None / HostToContainer / Bidirectional；空串表示不写。 */
  mountPropagation: string;
  name: string;
  readOnly: boolean;
  subPath: string;
  subPathExpr: string;
  /** true ⇒ 使用 subPathExpr（与原版「固定路径/表达式」开关一致）。 */
  useSubPathExpr: boolean;
}

export interface EnvVarInput {
  /** resourceFieldRef 的除数，例如 1。 */
  divisor: string;
  name: string;
  /** value(字面量) / fieldRef / resourceFieldRef / configMapKeyRef / secretKeyRef */
  refKey: string;
  refName: string;
  /** resourceFieldRef 的资源路径，例如 limits.cpu。 */
  resource: string;
  source:
    | 'configMapKeyRef'
    | 'fieldRef'
    | 'resourceFieldRef'
    | 'secretKeyRef'
    | 'value';
  value: string;
}

export interface EnvFromInput {
  /** configMapRef / secretRef */
  name: string;
  prefix: string;
  type: 'configMapRef' | 'secretRef';
}

export interface ContainerPortInput {
  containerPort: number | undefined;
  hostPort: number | undefined;
  name: string;
  protocol: '' | 'SCTP' | 'TCP' | 'UDP';
}

export interface ProbeInput {
  /** 多行文本，每行一个参数（仅 exec 用）。 */
  command: string;
  enabled: boolean;
  failureThreshold: number;
  initialDelaySeconds: number;
  path: string;
  periodSeconds: number;
  port: number | undefined;
  successThreshold: number;
  timeoutSeconds: number;
  type: 'exec' | 'httpGet' | 'tcpSocket';
}

export interface ResourceInput {
  /** none / amd.com/gpu / nvidia.com/gpu */
  gpu: string;
  gpuCount: number;
  limitsCpu: string;
  limitsMemory: string;
  requestsCpu: string;
  requestsMemory: string;
}

export interface LifecycleHookInput {
  /** 多行文本，每行一个参数（exec）。 */
  command: string;
  enabled: boolean;
  path: string;
  port: number | undefined;
  type: 'exec' | 'httpGet';
}

export interface LifecycleInput {
  postStart: LifecycleHookInput;
  preStop: LifecycleHookInput;
}

export interface SecurityContextInput {
  allowPrivilegeEscalation: boolean;
  privileged: boolean;
  readOnlyRootFilesystem: boolean;
  runAsGroup: number | undefined;
  runAsUser: number | undefined;
}

export interface ContainerInput {
  args: string;
  command: string;
  env: EnvVarInput[];
  envFrom: EnvFromInput[];
  image: string;
  imagePullPolicy: 'Always' | 'IfNotPresent' | 'Never';
  imagePullSecret: string;
  kind: 'init' | 'work';
  lifecycle: LifecycleInput;
  livenessProbe: ProbeInput;
  name: string;
  ports: ContainerPortInput[];
  readinessProbe: ProbeInput;
  resources: ResourceInput;
  securityContext: SecurityContextInput;
  startupProbe: ProbeInput;
  volumeMounts: VolumeMountInput[];
  workingDir: string;
}

export type VolumeType =
  | 'configMap'
  | 'emptyDir'
  | 'hostPath'
  | 'nfs'
  | 'persistentVolumeClaim'
  | 'projected'
  | 'secret';

export interface VolumeItemInput {
  key: string;
  /** 八进制权限（如 420 = 0644）；undefined 表示跟随 defaultMode。 */
  mode: number | undefined;
  path: string;
}

export interface ProjectedSourceInput {
  /** serviceAccountToken 的 audience。 */
  audience: string;
  /** serviceAccountToken 的过期秒数。 */
  expirationSeconds: number | undefined;
  /** downwardAPI 的字段路径。 */
  fieldPath: string;
  /** configMap / secret 的条目（可选）。 */
  items: VolumeItemInput[];
  /** configMap / secret 的对象名。 */
  name: string;
  optional: boolean;
  /** serviceAccountToken / downwardAPI 的挂载路径。 */
  path: string;
  type: 'configMap' | 'downwardAPI' | 'secret' | 'serviceAccountToken';
}

/** Pod 级数据卷（spec.template.spec.volumes[i]）。 */
export interface VolumeInput {
  configMapName: string;
  configMapOptional: boolean;
  defaultMode: number;
  hostPathPath: string;
  hostPathType: string;
  /** configMap / secret 的条目（key → path + mode）。 */
  items: VolumeItemInput[];
  name: string;
  nfsPath: string;
  nfsReadOnly: boolean;
  nfsServer: string;
  pvcName: string;
  /** projected 卷的投影源。 */
  projectedSources: ProjectedSourceInput[];
  secretName: string;
  secretOptional: boolean;
  type: VolumeType;
}

/** StatefulSet 的 spec.volumeClaimTemplates[i]。 */
export interface VolumeClaimTemplateInput {
  accessModes: string[];
  name: string;
  storage: string;
  storageClassName: string;
  volumeMode: 'Block' | 'Filesystem';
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
  /** Pod 级数据卷。 */
  volumes: VolumeInput[];
  /** StatefulSet 的存储卷声明模板。 */
  volumeClaimTemplates: VolumeClaimTemplateInput[];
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

function linesOf(text: string): string[] {
  return (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function envSpec(env: EnvVarInput): null | Record<string, any> {
  const name = (env.name ?? '').trim();
  if (!name) return null;
  switch (env.source) {
    case 'configMapKeyRef': {
      return {
        name,
        valueFrom: {
          configMapKeyRef: {
            key: (env.refKey ?? '').trim(),
            name: (env.refName ?? '').trim(),
          },
        },
      };
    }
    case 'fieldRef': {
      return {
        name,
        valueFrom: { fieldRef: { fieldPath: (env.refKey ?? '').trim() } },
      };
    }
    case 'resourceFieldRef': {
      return {
        name,
        valueFrom: {
          resourceFieldRef: {
            resource: (env.resource ?? '').trim(),
            ...(env.divisor?.trim() ? { divisor: env.divisor.trim() } : {}),
          },
        },
      };
    }
    case 'secretKeyRef': {
      return {
        name,
        valueFrom: {
          secretKeyRef: {
            key: (env.refKey ?? '').trim(),
            name: (env.refName ?? '').trim(),
          },
        },
      };
    }
    default: {
      return { name, value: env.value ?? '' };
    }
  }
}

function containerPortSpec(
  port: ContainerPortInput,
): null | Record<string, any> {
  if (port.containerPort === undefined || port.containerPort === null)
    return null;
  return {
    containerPort: Number(port.containerPort),
    ...(port.hostPort === undefined || port.hostPort === null
      ? {}
      : { hostPort: Number(port.hostPort) }),
    ...(port.name?.trim() ? { name: port.name.trim() } : {}),
    ...(port.protocol ? { protocol: port.protocol } : {}),
  };
}

function resourcesSpec(resources: ResourceInput): null | Record<string, any> {
  const requests: Record<string, string> = {};
  const limits: Record<string, string> = {};
  if ((resources.requestsCpu ?? '').trim()) {
    requests.cpu = resources.requestsCpu.trim();
  }
  if ((resources.requestsMemory ?? '').trim()) {
    requests.memory = resources.requestsMemory.trim();
  }
  if ((resources.limitsCpu ?? '').trim())
    limits.cpu = resources.limitsCpu.trim();
  if ((resources.limitsMemory ?? '').trim()) {
    limits.memory = resources.limitsMemory.trim();
  }
  if (
    resources.gpu &&
    resources.gpu !== 'none' &&
    resources.gpuCount !== undefined &&
    resources.gpuCount > 0
  ) {
    limits[resources.gpu] = String(resources.gpuCount);
    requests[resources.gpu] = String(resources.gpuCount);
  }
  const out: Record<string, any> = {};
  if (Object.keys(limits).length > 0) out.limits = limits;
  if (Object.keys(requests).length > 0) out.requests = requests;
  return Object.keys(out).length > 0 ? out : null;
}

function probeSpec(probe: ProbeInput): null | Record<string, any> {
  if (!probe.enabled) return null;
  const out: Record<string, any> = {
    failureThreshold: probe.failureThreshold,
    initialDelaySeconds: probe.initialDelaySeconds,
    periodSeconds: probe.periodSeconds,
    successThreshold: probe.successThreshold,
    timeoutSeconds: probe.timeoutSeconds,
  };
  switch (probe.type) {
    case 'exec': {
      out.exec = { command: linesOf(probe.command) };
      break;
    }
    case 'httpGet': {
      out.httpGet = {
        path: (probe.path ?? '').trim() || '/',
        port: Number(probe.port),
      };
      break;
    }
    default: {
      out.tcpSocket = { port: Number(probe.port) };
    }
  }
  return out;
}

function hookSpec(hook: LifecycleHookInput): null | Record<string, any> {
  if (!hook.enabled) return null;
  if (hook.type === 'exec') {
    return { exec: { command: linesOf(hook.command) } };
  }
  return {
    httpGet: {
      path: (hook.path ?? '').trim() || '/',
      port: Number(hook.port),
    },
  };
}

function lifecycleSpec(lifecycle: LifecycleInput): null | Record<string, any> {
  const postStart = hookSpec(lifecycle.postStart);
  const preStop = hookSpec(lifecycle.preStop);
  if (!postStart && !preStop) return null;
  return {
    ...(postStart ? { postStart } : {}),
    ...(preStop ? { preStop } : {}),
  };
}

function securityContextSpec(
  securityContext: SecurityContextInput,
): null | Record<string, any> {
  const out: Record<string, any> = {};
  if (securityContext.allowPrivilegeEscalation === false) {
    out.allowPrivilegeEscalation = false;
  }
  if (securityContext.privileged) out.privileged = true;
  if (securityContext.readOnlyRootFilesystem) {
    out.readOnlyRootFilesystem = true;
  }
  if (securityContext.runAsGroup !== undefined) {
    out.runAsGroup = securityContext.runAsGroup;
  }
  if (securityContext.runAsUser !== undefined) {
    out.runAsUser = securityContext.runAsUser;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function mountSubPathSpec(mount: VolumeMountInput): Record<string, any> {
  if (mount.useSubPathExpr) {
    return { subPathExpr: (mount.subPathExpr ?? '').trim() };
  }
  return mount.subPath?.trim() ? { subPath: mount.subPath.trim() } : {};
}

function containerSpec(container: ContainerInput) {
  const volumeMounts = (container.volumeMounts ?? [])
    .filter(
      (mount) => (mount.name ?? '').trim() && (mount.mountPath ?? '').trim(),
    )
    .map((mount) => ({
      mountPath: mount.mountPath.trim(),
      name: mount.name.trim(),
      ...(mount.readOnly ? { readOnly: true } : {}),
      ...mountSubPathSpec(mount),
      ...(mount.mountPropagation
        ? { mountPropagation: mount.mountPropagation }
        : {}),
    }));
  const command = linesOf(container.command);
  const args = linesOf(container.args);
  const env = (container.env ?? [])
    .map((item) => envSpec(item))
    .filter(Boolean);
  const envFrom = (container.envFrom ?? [])
    .filter((item) => (item.name ?? '').trim())
    .map((item) => ({
      ...(item.type === 'secretRef'
        ? { secretRef: { name: item.name.trim() } }
        : { configMapRef: { name: item.name.trim() } }),
      ...(item.prefix?.trim() ? { prefix: item.prefix.trim() } : {}),
    }));
  const ports = (container.ports ?? [])
    .map((port) => containerPortSpec(port))
    .filter(Boolean);
  const resources = resourcesSpec(
    container.resources ?? {
      limitsCpu: '',
      limitsMemory: '',
      requestsCpu: '',
      requestsMemory: '',
    },
  );
  const lifecycle = lifecycleSpec(
    container.lifecycle ?? {
      postStart: {
        command: '',
        enabled: false,
        path: '/',
        port: undefined,
        type: 'exec',
      },
      preStop: {
        command: '',
        enabled: false,
        path: '/',
        port: undefined,
        type: 'exec',
      },
    },
  );
  const securityContext = securityContextSpec(container.securityContext);
  const livenessProbe = probeSpec(container.livenessProbe);
  const readinessProbe = probeSpec(container.readinessProbe);
  const startupProbe = probeSpec(container.startupProbe);

  return {
    ...(args.length > 0 ? { args } : {}),
    ...(command.length > 0 ? { command } : {}),
    ...(env.length > 0 ? { env } : {}),
    ...(envFrom.length > 0 ? { envFrom } : {}),
    image: container.image.trim(),
    imagePullPolicy: container.imagePullPolicy,
    ...(lifecycle ? { lifecycle } : {}),
    ...(livenessProbe ? { livenessProbe } : {}),
    name: container.name.trim(),
    ...(ports.length > 0 ? { ports } : {}),
    ...(readinessProbe ? { readinessProbe } : {}),
    ...(resources ? { resources } : {}),
    ...(securityContext ? { securityContext } : {}),
    ...(startupProbe ? { startupProbe } : {}),
    ...(volumeMounts.length > 0 ? { volumeMounts } : {}),
    ...((container.workingDir ?? '').trim()
      ? { workingDir: container.workingDir.trim() }
      : {}),
  };
}

function itemsSpec(items: VolumeItemInput[]): Record<string, any>[] {
  return items
    .filter((item) => (item.key ?? '').trim())
    .map((item) => ({
      key: item.key.trim(),
      ...(item.mode === undefined ? {} : { mode: item.mode }),
      path: (item.path ?? '').trim() || item.key.trim(),
    }));
}

function projectedSourcesSpec(
  sources: ProjectedSourceInput[],
): Record<string, any>[] {
  return sources.map((source) => {
    switch (source.type) {
      case 'configMap': {
        return {
          configMap: {
            name: source.name.trim(),
            ...(source.optional ? { optional: true } : {}),
            ...(source.items.length > 0
              ? { items: itemsSpec(source.items) }
              : {}),
          },
        };
      }
      case 'downwardAPI': {
        const items = source.items
          .filter((item) => (item.key ?? '').trim())
          .map((item) => ({
            fieldRef: { fieldPath: item.key.trim() },
            ...(item.mode === undefined ? {} : { mode: item.mode }),
            path: (item.path ?? '').trim() || item.key.trim(),
          }));
        if (items.length === 0) {
          items.push({
            fieldRef: { fieldPath: source.fieldPath.trim() },
            path: source.path.trim(),
          });
        }
        return { downwardAPI: { items } };
      }
      case 'secret': {
        return {
          secret: {
            name: source.name.trim(),
            ...(source.optional ? { optional: true } : {}),
            ...(source.items.length > 0
              ? { items: itemsSpec(source.items) }
              : {}),
          },
        };
      }
      default: {
        return {
          serviceAccountToken: {
            path: source.path.trim(),
            ...(source.audience.trim()
              ? { audience: source.audience.trim() }
              : {}),
            ...(source.expirationSeconds === undefined
              ? {}
              : { expirationSeconds: source.expirationSeconds }),
          },
        };
      }
    }
  });
}

/** 单个 Pod 数据卷（按类型展开）。 */
function volumeSpec(volume: VolumeInput): Record<string, any> {
  const name = volume.name.trim();
  switch (volume.type) {
    case 'configMap': {
      const items = itemsSpec(volume.items);
      return {
        configMap: {
          name: volume.configMapName.trim(),
          ...(volume.configMapOptional ? { optional: true } : {}),
          ...(volume.defaultMode === 420
            ? {}
            : { defaultMode: volume.defaultMode }),
          ...(items.length > 0 ? { items } : {}),
        },
        name,
      };
    }
    case 'emptyDir': {
      return { emptyDir: {}, name };
    }
    case 'hostPath': {
      return {
        hostPath: {
          path: volume.hostPathPath.trim(),
          ...(volume.hostPathType ? { type: volume.hostPathType } : {}),
        },
        name,
      };
    }
    case 'nfs': {
      return {
        name,
        nfs: {
          path: volume.nfsPath.trim(),
          server: volume.nfsServer.trim(),
          ...(volume.nfsReadOnly ? { readOnly: true } : {}),
        },
      };
    }
    case 'persistentVolumeClaim': {
      return {
        name,
        persistentVolumeClaim: { claimName: volume.pvcName.trim() },
      };
    }
    case 'projected': {
      return {
        name,
        projected: {
          ...(volume.defaultMode === 420
            ? {}
            : { defaultMode: volume.defaultMode }),
          sources: projectedSourcesSpec(volume.projectedSources),
        },
      };
    }
    default: {
      const items = itemsSpec(volume.items);
      return {
        name,
        secret: {
          secretName: volume.secretName.trim(),
          ...(volume.secretOptional ? { optional: true } : {}),
          ...(volume.defaultMode === 420
            ? {}
            : { defaultMode: volume.defaultMode }),
          ...(items.length > 0 ? { items } : {}),
        },
      };
    }
  }
}

/** StatefulSet 的存储卷声明模板。 */
function volumeClaimTemplateSpec(
  template: VolumeClaimTemplateInput,
): Record<string, any> {
  return {
    apiVersion: 'v1',
    kind: 'PersistentVolumeClaim',
    metadata: {
      name: template.name.trim(),
      annotations: { 'k8s.kuboard.cn/pvcType': 'Dynamic' },
    },
    spec: {
      accessModes: template.accessModes,
      resources: { requests: { storage: template.storage.trim() } },
      ...(template.storageClassName
        ? { storageClassName: template.storageClassName }
        : {}),
      volumeMode: template.volumeMode,
    },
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
  const volumes = (state.volumes ?? [])
    .filter((volume) => (volume.name ?? '').trim())
    .map((volume) => volumeSpec(volume));
  if (volumes.length > 0) podSpec.volumes = volumes;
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
    ...(state.volumeClaimTemplates.length > 0
      ? {
          volumeClaimTemplates: state.volumeClaimTemplates.map((template) =>
            volumeClaimTemplateSpec(template),
          ),
        }
      : {}),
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

    const portNames = new Set<string>();
    for (const port of container.ports ?? []) {
      if (port.containerPort === undefined) {
        return `容器 ${containerName} 的端口需要填写容器端口`;
      }
      if (port.containerPort < 1 || port.containerPort > 65_535) {
        return `容器 ${containerName} 的容器端口必须在 1-65535 之间`;
      }
      const portName = (port.name ?? '').trim();
      if (portName) {
        if (!isDns1123Label(portName)) {
          return `容器 ${containerName} 的端口名不合法`;
        }
        if (portNames.has(portName)) {
          return `容器 ${containerName} 的端口名重复：${portName}`;
        }
        portNames.add(portName);
      }
    }

    for (const envFrom of container.envFrom ?? []) {
      if (!(envFrom.name ?? '').trim()) {
        return `容器 ${containerName} 的导入项需要选择配置字典或密文`;
      }
    }

    for (const envVar of container.env ?? []) {
      if (!(envVar.name ?? '').trim()) {
        return `容器 ${containerName} 的环境变量缺少名称`;
      }
      if (
        envVar.source === 'resourceFieldRef' &&
        !(envVar.resource ?? '').trim()
      ) {
        return `容器 ${containerName} 的环境变量 ${envVar.name} 缺少资源字段`;
      }
      if (envVar.source !== 'value' && envVar.source !== 'resourceFieldRef') {
        if (!(envVar.refKey ?? '').trim()) {
          return `容器 ${containerName} 的环境变量 ${envVar.name} 缺少引用键`;
        }
        if (
          (envVar.source === 'configMapKeyRef' ||
            envVar.source === 'secretKeyRef') &&
          !(envVar.refName ?? '').trim()
        ) {
          return `容器 ${containerName} 的环境变量 ${envVar.name} 缺少引用对象`;
        }
      }
    }

    for (const [hookName, hook] of Object.entries({
      postStart: container.lifecycle?.postStart,
      preStop: container.lifecycle?.preStop,
    })) {
      if (!hook?.enabled) continue;
      if (hook.type === 'exec' && linesOf(hook.command).length === 0) {
        return `容器 ${containerName} 的 ${hookName} 需要填写执行命令`;
      }
      if (
        hook.type === 'httpGet' &&
        (hook.port === undefined || hook.port < 1 || hook.port > 65_535)
      ) {
        return `容器 ${containerName} 的 ${hookName} 需要填写 1-65535 的端口`;
      }
    }

    for (const [probeName, probe] of Object.entries({
      livenessProbe: container.livenessProbe,
      readinessProbe: container.readinessProbe,
      startupProbe: container.startupProbe,
    })) {
      if (!probe?.enabled) continue;
      if (
        (probe.type === 'httpGet' || probe.type === 'tcpSocket') &&
        (probe.port === undefined || probe.port < 1 || probe.port > 65_535)
      ) {
        return `容器 ${containerName} 的 ${probeName} 需要填写 1-65535 的端口`;
      }
      if (probe.type === 'exec' && linesOf(probe.command).length === 0) {
        return `容器 ${containerName} 的 ${probeName} 需要填写执行命令`;
      }
    }
  }

  const volumeNames = new Set<string>();
  for (const volume of state.volumes ?? []) {
    const volumeName = (volume.name ?? '').trim();
    if (!volumeName) return '数据卷名称不能为空';
    if (!isDns1123Label(volumeName)) {
      return `数据卷名称 ${volumeName} 需符合 DNS-1123`;
    }
    if (volumeNames.has(volumeName)) return `数据卷名称重复：${volumeName}`;
    volumeNames.add(volumeName);
    if (volume.type === 'persistentVolumeClaim' && !volume.pvcName.trim()) {
      return `数据卷 ${volumeName} 需要选择存储卷声明`;
    }
    if (volume.type === 'hostPath' && !volume.hostPathPath.trim()) {
      return `数据卷 ${volumeName} 需要填写宿主机路径`;
    }
    if (
      volume.type === 'nfs' &&
      (!volume.nfsServer.trim() || !volume.nfsPath.trim())
    ) {
      return `数据卷 ${volumeName} 需要填写 NFS server 与 path`;
    }
    if (volume.type === 'configMap' && !volume.configMapName.trim()) {
      return `数据卷 ${volumeName} 需要选择配置字典`;
    }
    if (volume.type === 'secret' && !volume.secretName.trim()) {
      return `数据卷 ${volumeName} 需要选择密文`;
    }
    for (const item of volume.items ?? []) {
      if (!(item.key ?? '').trim()) continue;
      const itemPath = (item.path ?? '').trim();
      if (itemPath.startsWith('/') || itemPath.startsWith('..')) {
        return `数据卷 ${volumeName} 的条目路径不能以 / 或 .. 开头`;
      }
    }
    if (volume.type === 'projected') {
      if (volume.projectedSources.length === 0) {
        return `投影卷 ${volumeName} 至少需要一个投影源`;
      }
      for (const source of volume.projectedSources) {
        if (
          (source.type === 'configMap' || source.type === 'secret') &&
          !source.name.trim()
        ) {
          return `数据卷 ${volumeName} 的投影源需要选择对象`;
        }
        if (
          (source.type === 'serviceAccountToken' ||
            (source.type === 'downwardAPI' && source.items.length === 0)) &&
          !source.path.trim()
        ) {
          return `数据卷 ${volumeName} 的投影源需要填写挂载路径`;
        }
        if (source.type === 'downwardAPI') {
          const items = source.items.filter((item) => (item.key ?? '').trim());
          if (items.length > 0) {
            for (const item of items) {
              const itemPath = (item.path ?? '').trim();
              if (!itemPath) {
                return `数据卷 ${volumeName} 的下行接口条目需要填写路径`;
              }
              if (itemPath.startsWith('/') || itemPath.startsWith('..')) {
                return `数据卷 ${volumeName} 的下行接口路径不能以 / 或 .. 开头`;
              }
            }
          } else if (!source.fieldPath.trim() || !source.path.trim()) {
            return `数据卷 ${volumeName} 的下行接口投影源需要填写字段路径与路径`;
          }
        }
      }
    }
  }

  const vctNames = new Set<string>();
  for (const template of state.volumeClaimTemplates ?? []) {
    const templateName = (template.name ?? '').trim();
    if (!templateName) return '存储卷声明模板名称不能为空';
    if (!isDns1123Label(templateName)) {
      return `存储卷声明模板 ${templateName} 名称需符合 DNS-1123`;
    }
    if (vctNames.has(templateName)) {
      return `存储卷声明模板名称重复：${templateName}`;
    }
    vctNames.add(templateName);
    if (!template.storage.trim()) {
      return `存储卷声明模板 ${templateName} 需要填写需求容量`;
    }
    if (!template.storageClassName) {
      return `存储卷声明模板 ${templateName} 需要选择存储类`;
    }
  }
  if (
    state.kind !== 'statefulsets' &&
    (state.volumeClaimTemplates ?? []).length > 0
  ) {
    return '只有有状态副本集支持存储卷声明模板';
  }

  const allVolumeNames = new Set([...volumeNames, ...vctNames]);
  for (const container of state.containers) {
    for (const mount of container.volumeMounts ?? []) {
      const mountName = (mount.name ?? '').trim();
      const mountPath = (mount.mountPath ?? '').trim();
      if (!mountName && !mountPath) continue;
      if (!mountName) {
        return `容器 ${container.name} 的挂载需要选择数据卷`;
      }
      if (!allVolumeNames.has(mountName)) {
        return `容器 ${container.name} 挂载了不存在的数据卷 ${mountName}`;
      }
      if (!mountPath) {
        return `容器 ${container.name} 的挂载需要填写挂载路径`;
      }
      if (mount.useSubPathExpr && !(mount.subPathExpr ?? '').trim()) {
        return `容器 ${container.name} 的 subPathExpr 不能为空`;
      }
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

/* ============================== 镜像仓库密文 ============================== */

export interface RegistryCredential {
  password: string;
  server: string;
  username: string;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCodePoint(byte);
  return btoa(binary);
}

/** 镜像仓库地址：host 或 host:port，可带路径（如 registry.example.com/ns）。 */
export function isRegistryServer(value: string): boolean {
  const text = (value ?? '').trim();
  if (!text) return false;
  return /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?(:\d{1,5})?(\/[\w./-]+)?$/i.test(text);
}

export function validateRegistryCredentials(
  entries: RegistryCredential[],
): null | string {
  const rows = entries.filter(
    (entry) => entry.server.trim() || entry.username.trim() || entry.password,
  );
  if (rows.length === 0) return '请至少填写一个镜像仓库';
  for (const entry of rows) {
    if (!entry.server.trim()) return '请填写镜像仓库地址';
    if (!isRegistryServer(entry.server)) {
      return '镜像仓库地址格式不正确，例如 registry.example.com:5000';
    }
  }
  return null;
}

/** dockerconfigjson 密文（原版「新增镜像仓库密文」的数据形态）。 */
export function buildDockerConfigSecret(
  name: string,
  namespace: string,
  entries: RegistryCredential[],
  labels: Record<string, string> = {},
  annotations: Record<string, string> = {},
): Record<string, any> {
  const auths: Record<string, any> = {};
  for (const entry of entries) {
    const server = entry.server.trim();
    if (!server) continue;
    const username = entry.username;
    const password = entry.password;
    auths[server] = {
      auth: toBase64(`${username}:${password}`),
      password,
      username,
    };
  }
  return {
    apiVersion: 'v1',
    data: {
      '.dockerconfigjson': toBase64(JSON.stringify({ auths })),
    },
    kind: 'Secret',
    metadata: {
      name: name.trim(),
      ...(namespace ? { namespace } : {}),
      ...(Object.keys(labels).length > 0 ? { labels } : {}),
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
    },
    type: 'kubernetes.io/dockerconfigjson',
  };
}

/* ============================== 存储卷声明 ============================== */

export interface PvcInput {
  accessModes: string[];
  name: string;
  storage: string;
  storageClassName: string;
}

export function buildPvcObject(
  state: PvcInput,
  namespace: string,
): Record<string, any> {
  return {
    apiVersion: 'v1',
    kind: 'PersistentVolumeClaim',
    metadata: {
      name: state.name.trim(),
      ...(namespace ? { namespace } : {}),
    },
    spec: {
      accessModes: state.accessModes,
      resources: { requests: { storage: state.storage.trim() } },
      ...(state.storageClassName
        ? { storageClassName: state.storageClassName }
        : {}),
    },
  };
}

/** K8s 资源数量（1Gi、500Mi、2G、1000m 等）。 */
export function isK8sQuantity(value: string): boolean {
  return /^[+-]?\d+(\.\d+)?(m|k|M|G|T|P|E|Ki|Mi|Gi|Ti|Pi|Ei)?$/.test(
    (value ?? '').trim(),
  );
}

export function validatePvc(state: PvcInput): null | string {
  const name = state.name.trim();
  if (!name) return '请填写名称';
  if (!isDns1123Subdomain(name)) {
    return '名称需符合 DNS-1123（小写字母/数字/中划线/点，长度 ≤ 253）';
  }
  if (state.accessModes.length === 0) return '请选择访问模式';
  if (!state.storage.trim()) return '请填写需求容量';
  if (!isK8sQuantity(state.storage)) {
    return '需求容量格式不正确，例如 1Gi、500Mi、2G';
  }
  return null;
}
