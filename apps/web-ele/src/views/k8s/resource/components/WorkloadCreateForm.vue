<script lang="ts" setup>
/**
 * 工作负载「从表单创建」页 —— 对齐原版 Kuboard v4.3.7.1 的创建向导。
 *
 * 上游真相源（实测，pod 内 WebDriver 逐项取证）：
 *
 *   页头  URL /k8s/{clusterId}/apps/v1/namespaces/{ns}/deployments
 *        标题「新增部署」（20px/600） + 官方文档/API 参考 外链 + 取消/保存（74x32，拼接圆角 8px）
 *   页签  基本信息 / 部署策略 / 容器组模板（40px 高，bg rgb(249,250,251)，激活色 rgb(57,90,143)）
 *   行    每行 = 120px 标签列（左侧 el-checkbox 兼作「是否启用」开关，必填项 disabled+checked）
 *               + 说明条（13px/700 白字，bg rgb(57,90,143)，高 28，padding 0 10px，行距 margin-bottom 12px）
 *               + 控件区；卡片 padding 20px、border 1px solid rgb(238,240,243)、下圆角 12px。
 *
 *   基本信息：名称空间（必填、只读 mono）/ 名称（必填、mono、placeholder "deployments name"）
 *             / 标签（说明「其他组件可以使用此标签检索当前控制器」+ 复选「同步修改 .spec.selector.matchLabels」默认勾选 + 新增）
 *             / 注解（新增）
 *   部署策略：标签选择器（必填；复选「始终与 .metadata.labels 保持一致」「同步修改 .spec.template.metadata.labels」默认勾选 + 新增）
 *             / 副本数（必填，默认 1）/ 更新策略（默认收起）/ 历史版本数（默认收起，默认 10）
 *             / 最小就绪时间（默认展开，0 + 「秒」）/ 截止时间（默认收起，默认 600）/ 暂停（默认关）
 *   容器组模板：「添加初始化容器」「添加工作容器」在外层页签内、内层页签上方（原版实测始终可见）；内层页签 基本信息 / 容器信息 / 数据卷 / 容器组，
 *             空态文案「请先选择一个容器」；容器字段 名称 / 镜像标签 / 镜像仓库密文 / 镜像拉取策略
 *             （Always / IfNotPresent / Never）。
 *
 * 与上游的**有意偏差**（报告中逐条登记）：
 *   ① 落点路由：上游在列表路由原地渲染向导，复刻落在隐藏路由 /k8s/resource/create（URL 不同，页面内容对齐）；
 *   ② 暂只开 deployments（其余工作负载 kind 仍走通用 YAML 创建页）；
 *   ③ 更新策略 / 历史版本数 / 截止时间 的**展开态**原版默认收起、未取到其内部控件 ⇒ 复刻按 K8s 语义补最小实现；
 *   ④ 「数据卷」页签原版内容未取到 ⇒ 明确标注未实现，不摆假控件；
 *   ⑤ 「从表单创建」的镜像仓库密文列表取当前名称空间的 Secrets（原版同样来源）。
 */
import type {
  ContainerInput,
  VolumeClaimTemplateInput,
  VolumeInput,
  WorkloadKind,
  WorkloadState,
} from '../createForms';

import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

import { buildWorkloadObject, validateWorkload } from '../createForms';
import ImagePullSecretDialog from './ImagePullSecretDialog.vue';
import PvcQuickCreateDialog from './PvcQuickCreateDialog.vue';

interface FormInfo {
  apiGroup: string;
  clusterId: string;
  namespace: string;
  resource: string;
  version: string;
}

const props = defineProps<{ info: FormInfo }>();

const router = useRouter();

/** 单类工作负载的向导文案（specTab/selector 决定规格页签的标题与首行）。 */
type KindCfg = {
  apiUrl: string;
  docUrl: string;
  kind: string;
  selector: boolean;
  selectorSync: boolean;
  specTab: string;
  title: string;
};

/**
 * resource 未知时的兜底规格（Deployment）。
 *
 * 独立常量，而不是 `KINDS.deployments!`：Record 的索引访问在
 * noUncheckedIndexedAccess 下带 undefined，要消掉 undefined 只能用非空断言，
 * 而非空断言被 oxlint 判红（typescript/no-non-null-assertion）。
 */
const DEFAULT_KIND: KindCfg = {
  docUrl:
    'https://kubernetes.io/zh-cn/docs/concepts/workloads/controllers/deployment/',
  apiUrl:
    'https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/workload-resources/deployment-v1/',
  kind: 'Deployment',
  selector: true,
  selectorSync: true,
  specTab: '部署策略',
  title: '新增部署',
};

/** 各类工作负载在向导里的文案/文档外链。 */
const KINDS: Record<string, KindCfg> = {
  cronjobs: {
    docUrl:
      'https://kubernetes.io/zh-cn/docs/concepts/workloads/controllers/cron-jobs/',
    apiUrl:
      'https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/workload-resources/cron-job-v1/',
    kind: 'CronJob',
    selector: false,
    selectorSync: false,
    specTab: '定时调度',
    title: '新增定时任务',
  },
  daemonsets: {
    docUrl:
      'https://kubernetes.io/zh-cn/docs/concepts/workloads/controllers/daemonset/',
    apiUrl:
      'https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/workload-resources/daemon-set-v1/',
    kind: 'DaemonSet',
    selector: true,
    selectorSync: true,
    specTab: '守护进程集规格',
    title: '新增守护进程集',
  },
  deployments: DEFAULT_KIND,
  jobs: {
    docUrl:
      'https://kubernetes.io/zh-cn/docs/concepts/workloads/controllers/job/',
    apiUrl:
      'https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/workload-resources/job-v1/',
    kind: 'Job',
    selector: false,
    selectorSync: false,
    specTab: '任务信息',
    title: '新增任务',
  },
  statefulsets: {
    docUrl:
      'https://kubernetes.io/zh-cn/docs/concepts/workloads/controllers/statefulset/',
    apiUrl:
      'https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/workload-resources/stateful-set-v1/',
    kind: 'StatefulSet',
    selector: true,
    selectorSync: true,
    specTab: '副本集规格',
    title: '新增有状态副本集',
  },
};

const kindCfg = computed(() => KINDS[props.info.resource] ?? DEFAULT_KIND);

const topTab = ref<'metadata' | 'strategy' | 'template'>('metadata');
const innerTab = ref<'basic' | 'container' | 'group' | 'volume'>('container');

/* ---------------- 基本信息 ---------------- */
const name = ref('');
const labelRows = ref<Array<{ key: string; value: string }>>([]);
const annotationRows = ref<Array<{ key: string; value: string }>>([]);
const syncSpecSelector = ref(true);

/* ---------------- 部署策略 ---------------- */
const selectorRows = ref<Array<{ key: string; value: string }>>([]);
// 原版实测：只有 Deployment / StatefulSet / DaemonSet 用折叠分区；
// Job / CronJob 是普通行（32px、48 间距、无蓝条）。
const specSections = computed(() =>
  ['daemonsets', 'deployments', 'statefulsets'].includes(props.info.resource),
);
// 原版实测：只有 Deployment 默认收起「更新策略 / 历史版本数 / 截止时间」，
// StatefulSet 与 DaemonSet 的三项都是展开的。
const secState = reactive<Record<string, boolean>>(
  props.info.resource === 'deployments'
    ? { 更新策略: false, 历史版本数: false, 截止时间: false }
    : {},
);
const secIsOpen = (key: string) =>
  specSections.value ? secState[key] !== false : true;
const toggleSec = (key: string) => {
  if (!specSections.value) return;
  secState[key] = !secIsOpen(key);
};

// 基本信息页：原版三行都是折叠分区，只有「注解」默认收起（实测 content 仅 28px）。
const metaState = reactive<Record<string, boolean>>({ 注解: false });
const metaIsOpen = (key: string) => metaState[key] !== false;
const metaToggle = (key: string) => {
  metaState[key] = !metaIsOpen(key);
};

const selectorKeepMeta = ref(true);
const selectorSyncTemplate = ref(true);

// 键值区始终可见（原版如此）：与 .metadata.labels 保持一致时镜像一份，直接编辑即接管。
watch(
  labelRows,
  (rows) => {
    if (!selectorKeepMeta.value) return;
    selectorRows.value = rows.map((row) => ({ ...row }));
  },
  { deep: true, immediate: true },
);
const replicas = ref(1);
const strategyOn = ref(false);
const strategyType = ref<'Recreate' | 'RollingUpdate'>('RollingUpdate');
const maxSurge = ref('25%');
const maxUnavailable = ref('25%');
const revisionHistoryOn = ref(false);
const revisionHistoryLimit = ref(10);
const minReadyOn = ref(true);
const minReadySeconds = ref(0);
const deadlineOn = ref(false);
const progressDeadlineSeconds = ref(600);
const paused = ref(false);

/* ---------------- StatefulSet ---------------- */
const serviceName = ref('');
const headlessServices = ref<string[]>([]);
const podManagementPolicy = ref<'OrderedReady' | 'Parallel'>('OrderedReady');
const partition = ref(0);
const updateType = ref<'OnDelete' | 'RollingUpdate'>('RollingUpdate');

/* ---------------- DaemonSet ---------------- */
const dsMaxUnavailable = ref(1);

/* ---------------- Job / CronJob ---------------- */
const completions = ref<number>();
const parallelism = ref<number>();
const jobRestartPolicy = ref<'Never' | 'OnFailure'>('OnFailure');
const backoffLimit = ref<number>();
const activeDeadlineSeconds = ref<number>();
const ttlSecondsAfterFinished = ref<number>();
const completionMode = ref<'Indexed' | 'NonIndexed'>('NonIndexed');
const jobLabelRows = ref<Array<{ key: string; value: string }>>([]);
const schedule = ref('* * * * *');
const suspend = ref(false);
const startingDeadlineSeconds = ref<number>();
const concurrencyPolicy = ref<'Allow' | 'Forbid' | 'Replace'>();
const successfulJobsHistoryLimit = ref<number>();
const failedJobsHistoryLimit = ref<number>();

const isDeployment = computed(() => props.info.resource === 'deployments');
const isStatefulSet = computed(() => props.info.resource === 'statefulsets');
const isDaemonSet = computed(() => props.info.resource === 'daemonsets');
const isJob = computed(() => props.info.resource === 'jobs');
const isCronJob = computed(() => props.info.resource === 'cronjobs');

/* ---------------- 数据卷 ---------------- */
const volumes = ref<VolumeInput[]>([]);
const volumeClaimTemplates = ref<VolumeClaimTemplateInput[]>([]);
const pvcNames = ref<string[]>([]);
const configMapNames = ref<string[]>([]);
const secretNames = ref<string[]>([]);
const storageClasses = ref<string[]>([]);

function emptyVolume(): VolumeInput {
  return {
    configMapName: '',
    configMapOptional: false,
    defaultMode: 420,
    hostPathPath: '',
    hostPathType: '',
    items: [],
    name: '',
    nfsPath: '',
    nfsReadOnly: false,
    nfsServer: '',
    pvcName: '',
    projectedSources: [],
    secretName: '',
    secretOptional: false,
    type: 'persistentVolumeClaim',
  };
}

function emptyVolumeClaimTemplate(): VolumeClaimTemplateInput {
  return {
    accessModes: ['ReadWriteOnce'],
    name: '',
    storage: '',
    storageClassName: '',
    volumeMode: 'Filesystem',
  };
}

function addVolume() {
  volumes.value.push(emptyVolume());
}

function removeVolume(index: number) {
  volumes.value.splice(index, 1);
}

function addVolumeClaimTemplate() {
  volumeClaimTemplates.value.push(emptyVolumeClaimTemplate());
}

function removeVolumeClaimTemplate(index: number) {
  volumeClaimTemplates.value.splice(index, 1);
}

function addMount(container: ContainerRow) {
  container.volumeMounts.push({
    mountPath: '',
    mountPropagation: '',
    name: '',
    readOnly: false,
    subPath: '',
    subPathExpr: '',
    useSubPathExpr: false,
  });
}

function removeMount(container: ContainerRow, index: number) {
  container.volumeMounts.splice(index, 1);
}

function openPvcDialog(volume: VolumeInput) {
  quickPvcVolume.value = volume;
  quickPvcOpen.value = true;
}

async function onPvcCreated(name: string) {
  await loadVolumeOptions();
  if (quickPvcVolume.value) quickPvcVolume.value.pvcName = name;
}

function addVolumeItem(items: VolumeInput['items']) {
  items.push({ key: '', mode: undefined, path: '' });
}

function removeVolumeItem(items: VolumeInput['items'], index: number) {
  items.splice(index, 1);
}

function addProjectedSource(volume: VolumeInput) {
  volume.projectedSources.push({
    audience: '',
    expirationSeconds: undefined,
    fieldPath: '',
    items: [],
    name: '',
    optional: false,
    path: '',
    type: 'configMap',
  });
}

function onProjectedSourceTypeChange(
  source: VolumeInput['projectedSources'][number],
) {
  if (source.type === 'downwardAPI' && source.items.length === 0) {
    addProjectedSourceItem(source);
  }
}

function addProjectedSourceItem(
  source: VolumeInput['projectedSources'][number],
) {
  source.items.push({ key: '', mode: undefined, path: '' });
}

/** 挂载下拉的候选：Pod 数据卷 + 存储卷声明模板名称（原版同口径）。 */
const volumeNameOptions = computed(() => [
  ...new Set(
    [
      ...volumes.value.map((volume) => (volume.name ?? '').trim()),
      ...volumeClaimTemplates.value.map((template) =>
        (template.name ?? '').trim(),
      ),
    ].filter(Boolean),
  ),
]);

function itemsOf(response: any): any[] {
  return Array.isArray(response?.items) ? response.items : [];
}

/* ---------------- 容器组模板 ---------------- */
/** 容器编辑器的分区展开状态（原版默认只展开「容器镜像」）。 */
const sections = ref({
  command: false,
  env: false,
  health: false,
  image: true,
  lifecycle: false,
  ports: false,
  resources: false,
  security: false,
});
interface ContainerRow extends ContainerInput {
  key: number;
}

function defaultResources(): ContainerInput['resources'] {
  return {
    gpu: 'none',
    gpuCount: 1,
    limitsCpu: '',
    limitsMemory: '',
    requestsCpu: '',
    requestsMemory: '',
  };
}

function defaultHook(): ContainerInput['lifecycle']['postStart'] {
  return {
    command: '',
    enabled: false,
    path: '/',
    port: undefined,
    type: 'exec',
  };
}

function defaultSecurityContext(): ContainerInput['securityContext'] {
  return {
    allowPrivilegeEscalation: true,
    privileged: false,
    readOnlyRootFilesystem: false,
    runAsGroup: undefined,
    runAsUser: undefined,
  };
}

function defaultProbe(): ContainerInput['livenessProbe'] {
  return {
    command: '',
    enabled: false,
    failureThreshold: 3,
    initialDelaySeconds: 0,
    path: '/',
    periodSeconds: 10,
    port: undefined,
    successThreshold: 1,
    timeoutSeconds: 1,
    type: 'httpGet',
  };
}

let seq = 0;
const containers = ref<ContainerRow[]>([]);
const activeKey = ref<null | number>(null);
const pullSecrets = ref<string[]>([]);
const podLabelRows = ref<Array<{ key: string; value: string }>>([]);
const podAnnotationRows = ref<Array<{ key: string; value: string }>>([]);

const activeContainer = computed(
  () => containers.value.find((c) => c.key === activeKey.value) ?? null,
);

function addContainer(kind: 'init' | 'work') {
  seq += 1;
  const row: ContainerRow = {
    args: '',
    command: '',
    env: [],
    envFrom: [],
    image: '',
    imagePullPolicy: 'IfNotPresent',
    imagePullSecret: '',
    key: seq,
    kind,
    lifecycle: { postStart: defaultHook(), preStop: defaultHook() },
    livenessProbe: defaultProbe(),
    name: '',
    ports: [],
    readinessProbe: defaultProbe(),
    resources: defaultResources(),
    securityContext: defaultSecurityContext(),
    startupProbe: defaultProbe(),
    volumeMounts: [],
    workingDir: '',
  };
  containers.value.push(row);
  activeKey.value = row.key;
  innerTab.value = 'container';
}

function addEnv(container: ContainerRow) {
  container.env.push({
    divisor: '',
    name: '',
    refKey: '',
    refName: '',
    resource: '',
    source: 'value',
    value: '',
  });
}

function addEnvFrom(container: ContainerRow) {
  container.envFrom.push({ name: '', prefix: '', type: 'configMapRef' });
}

function addContainerPort(container: ContainerRow) {
  container.ports.push({
    containerPort: undefined,
    hostPort: undefined,
    name: '',
    protocol: '',
  });
}

/** 三类健康检查（模板里 v-for 用，直接拿到可写对象）。 */
function probesOf(container: ContainerRow) {
  return [
    { label: '存活检查', probe: container.livenessProbe },
    { label: '就绪检查', probe: container.readinessProbe },
    { label: '启动检查', probe: container.startupProbe },
  ];
}

function removeContainer(key: number) {
  containers.value = containers.value.filter((c) => c.key !== key);
  if (activeKey.value === key) activeKey.value = null;
}

/* ---------------- 通用小工具 ---------------- */
function addRow(rows: Array<{ key: string; value: string }>) {
  rows.push({ key: '', value: '' });
}

function dropRow(rows: Array<{ key: string; value: string }>, index: number) {
  rows.splice(index, 1);
}

/** 集合端点（POST 用），与原版同一套 /k8s-api 代理口径。 */
const collectionPath = computed(() => {
  const { apiGroup, clusterId, namespace, resource } = props.info;
  if (!clusterId || !resource) return '';
  const version = props.info.version || 'v1';
  const base = apiGroup ? `/apis/${apiGroup}/${version}` : `/api/${version}`;
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s-api/${clusterId}${base}${ns}/${resource}`;
});

const saving = ref(false);
const quickSecretOpen = ref(false);
const quickPvcOpen = ref(false);
const quickPvcVolume = ref<null | VolumeInput>(null);

function formState(): WorkloadState {
  return {
    activeDeadlineSeconds: activeDeadlineSeconds.value ?? undefined,
    annotations: annotationRows.value,
    backoffLimit: backoffLimit.value ?? undefined,
    completionMode: completionMode.value,
    completions: completions.value ?? undefined,
    concurrencyPolicy: concurrencyPolicy.value,
    containers: containers.value.map((c) => ({
      args: c.args,
      command: c.command,
      env: c.env.map((envVar) => ({ ...envVar })),
      envFrom: c.envFrom.map((item) => ({ ...item })),
      image: c.image,
      imagePullPolicy: c.imagePullPolicy,
      imagePullSecret: c.imagePullSecret,
      kind: c.kind,
      lifecycle: {
        postStart: { ...c.lifecycle.postStart },
        preStop: { ...c.lifecycle.preStop },
      },
      livenessProbe: { ...c.livenessProbe },
      name: c.name,
      ports: c.ports.map((port) => ({ ...port })),
      readinessProbe: { ...c.readinessProbe },
      resources: { ...c.resources },
      securityContext: { ...c.securityContext },
      startupProbe: { ...c.startupProbe },
      volumeMounts: c.volumeMounts.map((mount) => ({ ...mount })),
      workingDir: c.workingDir,
    })),
    deadlineOn: deadlineOn.value,
    dsMaxUnavailable: dsMaxUnavailable.value,
    failedJobsHistoryLimit: failedJobsHistoryLimit.value ?? undefined,
    jobLabels: jobLabelRows.value,
    jobRestartPolicy: jobRestartPolicy.value,
    kind: props.info.resource as WorkloadKind,
    labels: labelRows.value,
    maxSurge: maxSurge.value,
    maxUnavailable: maxUnavailable.value,
    minReadyOn: minReadyOn.value,
    minReadySeconds: minReadySeconds.value,
    name: name.value,
    namespace: props.info.namespace,
    parallelism: parallelism.value ?? undefined,
    partition: partition.value,
    paused: paused.value,
    podAnnotationRows: podAnnotationRows.value,
    podLabelRows: podLabelRows.value,
    podManagementPolicy: podManagementPolicy.value,
    progressDeadlineSeconds: progressDeadlineSeconds.value,
    replicas: replicas.value,
    revisionHistoryLimit: revisionHistoryLimit.value,
    revisionHistoryOn: revisionHistoryOn.value,
    schedule: schedule.value,
    selectorKeepMeta: selectorKeepMeta.value,
    selectorRows: selectorRows.value,
    selectorSyncTemplate: selectorSyncTemplate.value,
    serviceName: serviceName.value,
    startingDeadlineSeconds: startingDeadlineSeconds.value ?? undefined,
    strategyOn: strategyOn.value,
    strategyType: strategyType.value,
    successfulJobsHistoryLimit: successfulJobsHistoryLimit.value ?? undefined,
    suspend: suspend.value,
    ttlSecondsAfterFinished: ttlSecondsAfterFinished.value ?? undefined,
    updateType: updateType.value,
    volumes: volumes.value,
    volumeClaimTemplates: volumeClaimTemplates.value,
  };
}

function validate(): boolean {
  const error = validateWorkload(formState());
  if (error) {
    ElMessage.warning(error);
    return false;
  }
  return true;
}

function buildObject(): Record<string, any> {
  return buildWorkloadObject(
    formState(),
    props.info.apiGroup,
    props.info.version,
  );
}

async function submit() {
  if (!collectionPath.value) {
    ElMessage.warning('无法从路由解析出资源定位信息');
    return;
  }
  if (!validate()) return;
  saving.value = true;
  try {
    await requestClient.post<any>(collectionPath.value, buildObject());
    ElMessage.success('创建成功');
    router.back();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}

function cancel() {
  router.back();
}

/** 快捷创建密文成功后：刷新候选并回填当前容器。 */
async function onSecretCreated(secretName: string) {
  await loadPullSecrets();
  if (activeKey.value !== null) {
    const container = containers.value.find(
      (item) => item.key === activeKey.value,
    );
    if (container) container.imagePullSecret = secretName;
  }
}

/** 镜像仓库密文候选：当前名称空间的 Secrets（取不到就只留空）。 */
async function loadPullSecrets() {
  const { clusterId, namespace } = props.info;
  if (!clusterId || !namespace) return;
  try {
    const res = await requestClient.get<any>(
      `/k8s-api/${clusterId}/api/v1/namespaces/${namespace}/secrets`,
    );
    const items = res?.items ?? [];
    pullSecrets.value = items
      .filter((s: any) => s?.type === 'kubernetes.io/dockerconfigjson')
      .map((s: any) => String(s?.metadata?.name ?? ''))
      .filter(Boolean);
  } catch {
    pullSecrets.value = [];
  }
}

/** 无头服务候选：StatefulSet 的 serviceName 只能指向 clusterIP=None 的服务。 */
async function loadHeadlessServices() {
  const { clusterId, namespace } = props.info;
  if (!clusterId || !namespace) return;
  try {
    const res = await requestClient.get<any>(
      `/k8s-api/${clusterId}/api/v1/namespaces/${namespace}/services`,
    );
    const items = res?.items ?? [];
    headlessServices.value = items
      .filter((item: any) => item?.spec?.clusterIP === 'None')
      .map((item: any) => String(item?.metadata?.name ?? ''))
      .filter(Boolean);
  } catch {
    headlessServices.value = [];
  }
}

/** 数据卷下拉候选：PVC / ConfigMap / Secret / StorageClass。 */
async function loadVolumeOptions() {
  const { clusterId, namespace } = props.info;
  if (!clusterId) return;
  const base = `/k8s-api/${clusterId}/api/v1${
    namespace ? `/namespaces/${namespace}` : ''
  }`;
  const [pvc, cm, secret, sc] = await Promise.all([
    requestClient.get<any>(`${base}/persistentvolumeclaims`).catch(() => null),
    requestClient.get<any>(`${base}/configmaps`).catch(() => null),
    requestClient.get<any>(`${base}/secrets`).catch(() => null),
    requestClient
      .get<any>(`/k8s-api/${clusterId}/apis/storage.k8s.io/v1/storageclasses`)
      .catch(() => null),
  ]);
  pvcNames.value = itemsOf(pvc)
    .map((item: any) => String(item?.metadata?.name ?? ''))
    .filter(Boolean);
  configMapNames.value = itemsOf(cm)
    .map((item: any) => String(item?.metadata?.name ?? ''))
    .filter(Boolean);
  secretNames.value = itemsOf(secret)
    .map((item: any) => String(item?.metadata?.name ?? ''))
    .filter(Boolean);
  storageClasses.value = itemsOf(sc)
    .map((item: any) => String(item?.metadata?.name ?? ''))
    .filter(Boolean);
}

loadPullSecrets();
loadHeadlessServices();
loadVolumeOptions();
</script>

<template>
  <div class="wcf">
    <!-- 页头：标题 + 官方文档/API 参考 + 取消/保存（原版 74x32 拼接圆角） -->
    <div class="wcf-head">
      <span class="wcf-head__title">{{ kindCfg.title }}</span>
      <div class="wcf-head__right">
        <span class="wcf-links">
          <a
            class="wcf-link"
            :href="kindCfg.docUrl"
            rel="noreferrer"
            target="_blank"
            >官方文档</a
          >
          <a
            class="wcf-link"
            :href="kindCfg.apiUrl"
            rel="noreferrer"
            target="_blank"
            >API 参考</a
          >
        </span>
        <div class="wcf-btns">
          <el-button class="wcf-btn-l" @click="cancel">取消</el-button>
          <el-button
            class="wcf-btn-r"
            :loading="saving"
            type="primary"
            @click="submit"
          >
            保存
          </el-button>
        </div>
      </div>
    </div>

    <el-tabs v-model="topTab" class="wcf-tabs" type="card">
      <!-- ============ 基本信息 ============ -->
      <el-tab-pane label="基本信息" name="metadata">
        <div class="wcf-card wcf-secs">
          <div class="wcf-row wcf-row--sec">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">名称</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc wcf-desc--pill">
                <span>名称空间内不能重名</span>
              </div>
              <div v-if="metaIsOpen('名称')" class="wcf-row__body">
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">名称空间</div>
                  <div class="wcf-form-item__content">
                    <span class="wcf-mono">{{
                      info.namespace || '（集群级）'
                    }}</span>
                  </div>
                </div>
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">名称</div>
                  <div class="wcf-form-item__content">
                    <el-input
                      v-model="name"
                      class="wcf-mono-input"
                      :placeholder="`${info.resource} name`"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row wcf-row--sec">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">标签</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc wcf-desc--pill">
                <span>其他组件可以使用此标签检索当前控制器</span>
              </div>
              <div v-if="metaIsOpen('标签')" class="wcf-row__body">
                <el-checkbox
                  v-if="kindCfg.selectorSync"
                  v-model="syncSpecSelector"
                >
                  同步修改 .spec.selector.matchLabels
                </el-checkbox>
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in labelRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(labelRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button class="wcf-add" text @click="addRow(labelRows)">
                    新增
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row wcf-row--sec">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">注解</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div
                class="wcf-desc"
                :class="{ 'wcf-desc--pill': metaIsOpen('注解') }"
                @click="metaToggle('注解')"
              >
                <span>注解</span>
              </div>
              <div v-if="metaIsOpen('注解')" class="wcf-row__body">
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in annotationRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(annotationRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button
                    class="wcf-add"
                    text
                    @click="addRow(annotationRows)"
                  >
                    新增
                  </el-button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- ============ 部署策略 ============ -->
      <el-tab-pane :label="kindCfg.specTab" name="strategy">
        <div
          class="wcf-card wcf-spec"
          :class="{
            'wcf-secs': specSections,
            'wcf-spec--sections': specSections,
          }"
        >
          <div v-if="kindCfg.selector" class="wcf-row wcf-row--sec">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">标签选择器</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div
                class="wcf-desc"
                :class="{ 'wcf-desc--pill': secIsOpen('标签选择器') }"
                @click="toggleSec('标签选择器')"
              >
                <span
                  >匹配此标签选择器的容器组都将被认为是此控制器管理的容器组。</span
                >
              </div>
              <div v-if="secIsOpen('标签选择器')" class="wcf-row__body">
                <el-checkbox v-model="selectorKeepMeta">
                  始终与 .metadata.labels 保持一致
                </el-checkbox>
                <el-checkbox v-model="selectorSyncTemplate">
                  同步修改 .spec.template.metadata.labels
                </el-checkbox>
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in selectorRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input
                      v-model="row.key"
                      @input="selectorKeepMeta = false"
                    />
                    <el-input
                      v-model="row.value"
                      @input="selectorKeepMeta = false"
                    />
                    <el-button text @click="dropRow(selectorRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button class="wcf-add" text @click="addRow(selectorRows)">
                    新增
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <template v-if="isDeployment">
            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">副本数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('副本数') }"
                  @click="toggleSec('副本数')"
                >
                  <span>此部署期望的副本数。</span>
                </div>
                <div v-if="secIsOpen('副本数')" class="wcf-row__body">
                  <el-input-number v-model="replicas" :min="0" />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox v-model="strategyOn">
                  <span class="wcf-row__title">更新策略</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('更新策略') }"
                  @click="toggleSec('更新策略')"
                >
                  <span>版本更新时，替换已有容器组的策略</span>
                </div>
                <div v-if="secIsOpen('更新策略')" class="wcf-row__body">
                  <el-radio-group v-model="strategyType">
                    <el-radio value="RollingUpdate">滚动更新</el-radio>
                    <el-radio value="Recreate">重新创建</el-radio>
                  </el-radio-group>
                  <div v-if="strategyType === 'RollingUpdate'" class="wcf-kv">
                    <div class="wcf-kv__row">
                      <span class="wcf-sub">最大峰值</span>
                      <el-input v-model="maxSurge" class="wcf-w120" />
                    </div>
                    <div class="wcf-kv__row">
                      <span class="wcf-sub">最大不可用</span>
                      <el-input v-model="maxUnavailable" class="wcf-w120" />
                    </div>
                  </div>
                </div>
                <div v-else class="wcf-row__empty"></div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox v-model="revisionHistoryOn">
                  <span class="wcf-row__title">历史版本数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('历史版本数') }"
                  @click="toggleSec('历史版本数')"
                >
                  <span
                    >保留历史 ReplicaSets 的数量，可用于回滚，默认为 10。</span
                  >
                </div>
                <div v-if="secIsOpen('历史版本数')" class="wcf-row__body">
                  <el-input-number v-model="revisionHistoryLimit" :min="0" />
                </div>
                <div v-else class="wcf-row__empty"></div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox v-model="minReadyOn">
                  <span class="wcf-row__title">最小就绪时间</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('最小就绪时间') }"
                  @click="toggleSec('最小就绪时间')"
                >
                  <span
                    >新建容器组就绪后在此指定时间内未出现故障，则将其视为可用，默认为
                    0。</span
                  >
                </div>
                <div v-if="secIsOpen('最小就绪时间')" class="wcf-row__body">
                  <el-input-number v-model="minReadySeconds" :min="0" />
                  <span class="wcf-suffix">秒</span>
                </div>
                <div v-else class="wcf-row__empty"></div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox v-model="deadlineOn">
                  <span class="wcf-row__title">截止时间</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('截止时间') }"
                  @click="toggleSec('截止时间')"
                >
                  <span
                    >如果在此指定时间内，未能完成所有容器组的处理，则被认为处理失败，默认为
                    600。</span
                  >
                </div>
                <div v-if="secIsOpen('截止时间')" class="wcf-row__body">
                  <el-input-number v-model="progressDeadlineSeconds" :min="1" />
                  <span class="wcf-suffix">秒</span>
                </div>
                <div v-else class="wcf-row__empty"></div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox v-model="paused">
                  <span class="wcf-row__title">暂停</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('暂停') }"
                  @click="toggleSec('暂停')"
                >
                  <span
                    >暂停后，对容器组模板的修改不会触发滚动更新；取消暂停时，累积的修改会一次性发布。
                    常用于「先改配置、确认无误后再放量」的场景。</span
                  >
                </div>
                <div v-if="secIsOpen('暂停')" class="wcf-row__body">
                  <el-switch v-model="paused" />
                </div>
                <div v-else class="wcf-row__empty"></div>
              </div>
            </div>
          </template>

          <template v-else-if="isStatefulSet">
            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">服务名</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('服务名') }"
                  @click="toggleSec('服务名')"
                >
                  <span
                    >治理此有状态副本集的服务名称。该服务必须是无头服务（clusterIP
                    为
                    None），用于为每个容器组提供稳定域名。创建后不可修改。</span
                  >
                </div>
                <div v-if="secIsOpen('服务名')" class="wcf-row__body">
                  <el-select
                    v-model="serviceName"
                    clearable
                    filterable
                    placeholder="请选择服务"
                    style="width: 100%"
                  >
                    <el-option
                      v-for="s in headlessServices"
                      :key="s"
                      :label="s"
                      :value="s"
                    />
                  </el-select>
                  <div class="wcf-line-hint">
                    治理此有状态副本集的服务名称。该服务必须是无头服务（clusterIP
                    为 None），用于为每个容器组提供稳定域名。创建后不可修改。
                  </div>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">容器组管理策略</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('容器组管理策略') }"
                  @click="toggleSec('容器组管理策略')"
                >
                  <span
                    >OrderedReady
                    表示按序号顺序创建容器组，前一个就绪后才创建下一个；Parallel
                    表示并行创建。创建后不可修改。</span
                  >
                </div>
                <div v-if="secIsOpen('容器组管理策略')" class="wcf-row__body">
                  <el-radio-group v-model="podManagementPolicy">
                    <el-radio value="OrderedReady">顺序就绪</el-radio>
                    <el-radio value="Parallel">并行</el-radio>
                  </el-radio-group>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">历史版本数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('历史版本数') }"
                  @click="toggleSec('历史版本数')"
                >
                  <span>保留的历史版本数。创建后不可修改。</span>
                </div>
                <div v-if="secIsOpen('历史版本数')" class="wcf-row__body">
                  <el-input-number v-model="revisionHistoryLimit" :min="0" />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">副本数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('副本数') }"
                  @click="toggleSec('副本数')"
                >
                  <span>此有状态副本集期望的副本数。</span>
                </div>
                <div v-if="secIsOpen('副本数')" class="wcf-row__body">
                  <el-input-number v-model="replicas" :min="0" />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">更新策略</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('更新策略') }"
                  @click="toggleSec('更新策略')"
                >
                  <span
                    >更新容器组时的策略。滚动更新会按序号从大到小依次替换；删除更新则需手动删除旧容器组。</span
                  >
                </div>
                <div v-if="secIsOpen('更新策略')" class="wcf-row__body">
                  <div class="wcf-sts-row">
                    <span class="wcf-sub wcf-sub--192">策略类型</span>
                    <el-radio-group v-model="updateType">
                      <el-radio value="RollingUpdate">滚动更新</el-radio>
                      <el-radio value="OnDelete">删除更新</el-radio>
                    </el-radio-group>
                  </div>
                  <div
                    v-if="updateType === 'RollingUpdate'"
                    class="wcf-sts-row"
                  >
                    <span class="wcf-sub wcf-sub--192">更新分区</span>
                    <el-input-number
                      v-model="partition"
                      :min="0"
                      style="width: 108px"
                    />
                    <span class="wcf-suffix">秒</span>
                    <span class="wcf-line-hint wcf-line-hint--inline">
                      仅序号大于或等于该值的容器组会被更新。
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">最小就绪时间</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('最小就绪时间') }"
                  @click="toggleSec('最小就绪时间')"
                >
                  <span
                    >新建容器组需保持就绪且无故障的最短时间，超过该时间才视为可用。</span
                  >
                </div>
                <div v-if="secIsOpen('最小就绪时间')" class="wcf-row__body">
                  <el-input-number
                    v-model="minReadySeconds"
                    :min="0"
                    :step="10"
                  />
                  <span class="wcf-suffix">秒</span>
                </div>
              </div>
            </div>

            <div class="wcf-footnote">
              存储卷声明模板在「容器组模板 →
              数据卷」页签中编辑，创建后不可修改。
            </div>
          </template>

          <template v-else-if="isDaemonSet">
            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">更新策略</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('更新策略') }"
                  @click="toggleSec('更新策略')"
                >
                  <span
                    >更新容器组时的策略。滚动更新会逐个替换旧容器组；删除更新则需手动删除旧容器组。</span
                  >
                </div>
                <div v-if="secIsOpen('更新策略')" class="wcf-row__body">
                  <el-radio-group v-model="updateType">
                    <el-radio value="RollingUpdate">滚动更新</el-radio>
                    <el-radio value="OnDelete">删除更新</el-radio>
                  </el-radio-group>
                  <div v-if="updateType === 'RollingUpdate'" class="wcf-kv">
                    <div class="wcf-kv__row">
                      <span class="wcf-sub">最大不可用</span>
                      <el-input-number v-model="dsMaxUnavailable" :min="0" />
                      <span class="wcf-suffix">
                        滚动更新过程中，允许同时不可用的容器组数量上限。
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">历史版本数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('历史版本数') }"
                  @click="toggleSec('历史版本数')"
                >
                  <span
                    >保留的历史版本（ControllerRevision）数量，可用于回滚，默认为
                    10。</span
                  >
                </div>
                <div v-if="secIsOpen('历史版本数')" class="wcf-row__body">
                  <el-input-number v-model="revisionHistoryLimit" :min="0" />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">最短就绪时间</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('最短就绪时间') }"
                  @click="toggleSec('最短就绪时间')"
                >
                  <span
                    >新建容器组就绪后，在此指定时间内未出现故障，才将其视为可用，默认为
                    0。</span
                  >
                </div>
                <div v-if="secIsOpen('最短就绪时间')" class="wcf-row__body">
                  <el-input-number
                    v-model="minReadySeconds"
                    :min="0"
                    :step="10"
                  />
                  <span class="wcf-suffix">秒</span>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="isJob">
            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">completions</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('completions') }"
                  @click="toggleSec('completions')"
                >
                  <span>期望的成功的容器组数。</span>
                </div>
                <div v-if="secIsOpen('completions')" class="wcf-row__body">
                  <el-input-number v-model="completions" :min="1" />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">并发容器组数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('并发容器组数') }"
                  @click="toggleSec('并发容器组数')"
                >
                  <span>同时执行的容器组最大数量。</span>
                </div>
                <div v-if="secIsOpen('并发容器组数')" class="wcf-row__body">
                  <el-input-number
                    v-model="parallelism"
                    :min="1"
                    placeholder="默认值为 1"
                  />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">容器组重启策略</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('容器组重启策略') }"
                  @click="toggleSec('容器组重启策略')"
                >
                  <span>失败后重试，或直接标记为失败。</span>
                </div>
                <div v-if="secIsOpen('容器组重启策略')" class="wcf-row__body">
                  <el-radio-group v-model="jobRestartPolicy">
                    <el-radio value="OnFailure">失败后重试</el-radio>
                    <el-radio value="Never">不重试</el-radio>
                  </el-radio-group>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">最大重试次数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('最大重试次数') }"
                  @click="toggleSec('最大重试次数')"
                >
                  <span>重试指定次数后，将任务标识成失败。</span>
                </div>
                <div v-if="secIsOpen('最大重试次数')" class="wcf-row__body">
                  <el-input-number
                    v-model="backoffLimit"
                    :min="0"
                    placeholder="默认值为 6"
                  />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">最大运行时长</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('最大运行时长') }"
                  @click="toggleSec('最大运行时长')"
                >
                  <span
                    >任务可以运行的最大时长，超过此时长，将自动被终止。</span
                  >
                </div>
                <div v-if="secIsOpen('最大运行时长')" class="wcf-row__body">
                  <el-input-number
                    v-model="activeDeadlineSeconds"
                    :min="0"
                    placeholder="默认不指定"
                  />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">完成后存活时间</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('完成后存活时间') }"
                  @click="toggleSec('完成后存活时间')"
                >
                  <span
                    >任务完成或失败后，保留该任务的时长。如果为
                    0，则完成或失败后，可立刻自动删除任务。</span
                  >
                </div>
                <div v-if="secIsOpen('完成后存活时间')" class="wcf-row__body">
                  <el-input-number
                    v-model="ttlSecondsAfterFinished"
                    :min="0"
                    placeholder="如果为空，则不自动删除"
                  />
                  <span class="wcf-suffix">秒</span>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">完成模式</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('完成模式') }"
                  @click="toggleSec('完成模式')"
                >
                  <span
                    >索引模式下每个容器组带有一个索引号（batch.kubernetes.io/job-completion-index）。</span
                  >
                </div>
                <div v-if="secIsOpen('完成模式')" class="wcf-row__body">
                  <el-radio-group v-model="completionMode">
                    <el-radio value="NonIndexed">非索引（NonIndexed）</el-radio>
                    <el-radio value="Indexed">索引（Indexed）</el-radio>
                  </el-radio-group>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="isCronJob">
            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">是否挂起</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('是否挂起') }"
                  @click="toggleSec('是否挂起')"
                >
                  <span>挂起期间不会创建新任务。</span>
                </div>
                <div v-if="secIsOpen('是否挂起')" class="wcf-row__body">
                  <el-switch
                    v-model="suspend"
                    active-text="挂起"
                    inactive-text="运行"
                  />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">Cron 表达式</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('Cron 表达式') }"
                  @click="toggleSec('Cron 表达式')"
                >
                  <span>分 时 日 月 周，例如 * * * * *。</span>
                </div>
                <div v-if="secIsOpen('Cron 表达式')" class="wcf-row__body">
                  <el-input v-model="schedule" class="wcf-mono-input" />
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">最大延迟启动时间</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('最大延迟启动时间') }"
                  @click="toggleSec('最大延迟启动时间')"
                >
                  <span
                    >实际执行中，可能有多种情况导致调度器错过调度的时刻（例如，挂起后恢复运行），如果当前离已错过的调度时刻不超过指定的秒数，则仍然启动该任务。</span
                  >
                </div>
                <div v-if="secIsOpen('最大延迟启动时间')" class="wcf-row__body">
                  <el-input-number
                    v-model="startingDeadlineSeconds"
                    :min="0"
                    placeholder="错过后放弃该调度机会"
                  />
                  <span class="wcf-suffix">秒</span>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">并发策略</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('并发策略') }"
                  @click="toggleSec('并发策略')"
                >
                  <span>默认为允许并发（Allow）。</span>
                </div>
                <div v-if="secIsOpen('并发策略')" class="wcf-row__body">
                  <el-radio-group v-model="concurrencyPolicy">
                    <el-radio value="Allow">允许并发（Allow）</el-radio>
                    <el-radio value="Forbid">禁止并发（Forbid）</el-radio>
                    <el-radio value="Replace">替换已有（Replace）</el-radio>
                  </el-radio-group>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">历史记录数</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('历史记录数') }"
                  @click="toggleSec('历史记录数')"
                >
                  <span>保留的成功 / 失败任务数量。</span>
                </div>
                <div
                  v-if="secIsOpen('历史记录数')"
                  class="wcf-row__body wcf-row__body--block"
                >
                  <div class="wcf-kv">
                    <div class="wcf-kv__row">
                      <span class="wcf-sub">最大成功历史记录数</span>
                      <el-input-number
                        v-model="successfulJobsHistoryLimit"
                        :min="0"
                        placeholder="默认值为 3"
                      />
                    </div>
                    <div class="wcf-kv__row">
                      <span class="wcf-sub">最大失败历史记录数</span>
                      <el-input-number
                        v-model="failedJobsHistoryLimit"
                        :min="0"
                        placeholder="默认值为 1"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="wcf-row wcf-row--sec">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">任务基本信息</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div
                  class="wcf-desc"
                  :class="{ 'wcf-desc--pill': secIsOpen('任务基本信息') }"
                  @click="toggleSec('任务基本信息')"
                >
                  <span>任务的标签与 Job 模板参数。</span>
                </div>
                <div
                  v-if="secIsOpen('任务基本信息')"
                  class="wcf-row__body wcf-row__body--block"
                >
                  <div class="wcf-kv">
                    <div
                      v-for="(row, i) in jobLabelRows"
                      :key="i"
                      class="wcf-kv__row"
                    >
                      <el-input v-model="row.key" />
                      <el-input v-model="row.value" />
                      <el-button text @click="dropRow(jobLabelRows, i)">
                        删除
                      </el-button>
                    </div>
                    <el-button
                      class="wcf-add"
                      text
                      @click="addRow(jobLabelRows)"
                    >
                      新增
                    </el-button>
                  </div>
                  <div class="wcf-form-item">
                    <div class="wcf-form-item__label">completions</div>
                    <div class="wcf-form-item__content">
                      <el-input-number v-model="completions" :min="1" />
                    </div>
                  </div>
                  <div class="wcf-form-item">
                    <div class="wcf-form-item__label">并发容器组数</div>
                    <div class="wcf-form-item__content">
                      <el-input-number
                        v-model="parallelism"
                        :min="1"
                        placeholder="默认值为 1"
                      />
                    </div>
                  </div>
                  <div class="wcf-form-item">
                    <div class="wcf-form-item__label">容器组重启策略</div>
                    <div class="wcf-form-item__content">
                      <el-radio-group v-model="jobRestartPolicy">
                        <el-radio value="OnFailure">失败后重试</el-radio>
                        <el-radio value="Never">不重试</el-radio>
                      </el-radio-group>
                    </div>
                  </div>
                  <div class="wcf-form-item">
                    <div class="wcf-form-item__label">最大重试次数</div>
                    <div class="wcf-form-item__content">
                      <el-input-number
                        v-model="backoffLimit"
                        :min="0"
                        placeholder="默认值为 6"
                      />
                    </div>
                  </div>
                  <div class="wcf-form-item">
                    <div class="wcf-form-item__label">最大运行时长</div>
                    <div class="wcf-form-item__content">
                      <el-input-number
                        v-model="activeDeadlineSeconds"
                        :min="0"
                        placeholder="默认不指定"
                      />
                    </div>
                  </div>
                  <div class="wcf-form-item">
                    <div class="wcf-form-item__label">完成后存活时间</div>
                    <div class="wcf-form-item__content">
                      <el-input-number
                        v-model="ttlSecondsAfterFinished"
                        :min="0"
                        placeholder="如果为空，则不自动删除"
                      />
                      <span class="wcf-suffix">秒</span>
                    </div>
                  </div>
                  <div class="wcf-form-item">
                    <div class="wcf-form-item__label">完成模式</div>
                    <div class="wcf-form-item__content">
                      <el-radio-group v-model="completionMode">
                        <el-radio value="NonIndexed">
                          非索引（NonIndexed）
                        </el-radio>
                        <el-radio value="Indexed">索引（Indexed）</el-radio>
                      </el-radio-group>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </template>
        </div>
      </el-tab-pane>

      <!-- ============ 容器组模板 ============ -->
      <el-tab-pane label="容器组模板" name="template">
        <div class="wcf-card">
          <!-- 原版实测：内层页签在左侧竖排；两个“添加容器”按钮是容器列表列顶部的按钮组 -->
          <el-tabs
            v-model="innerTab"
            class="wcf-tabs-inner"
            tab-position="left"
            type="card"
          >
            <el-tab-pane label="基本信息" name="basic">
              <div class="wcf-row">
                <div class="wcf-row__label">
                  <el-checkbox :model-value="true" disabled>
                    <span class="wcf-row__title">标签</span>
                  </el-checkbox>
                </div>
                <div class="wcf-row__content">
                  <div class="wcf-desc">
                    <span>容器组的标签（.spec.template.metadata.labels）</span>
                  </div>
                  <div class="wcf-row__body">
                    <div v-if="selectorSyncTemplate" class="wcf-mono">
                      与标签选择器保持一致
                    </div>
                    <div v-else class="wcf-kv">
                      <div
                        v-for="(row, i) in podLabelRows"
                        :key="i"
                        class="wcf-kv__row"
                      >
                        <el-input v-model="row.key" />
                        <el-input v-model="row.value" />
                        <el-button text @click="dropRow(podLabelRows, i)">
                          删除
                        </el-button>
                      </div>
                      <el-button
                        class="wcf-add"
                        text
                        @click="addRow(podLabelRows)"
                      >
                        新增
                      </el-button>
                    </div>
                  </div>
                </div>
              </div>
              <div class="wcf-row">
                <div class="wcf-row__label">
                  <el-checkbox :model-value="true" disabled>
                    <span class="wcf-row__title">注解</span>
                  </el-checkbox>
                </div>
                <div class="wcf-row__content">
                  <div class="wcf-desc">
                    <span
                      >容器组的注解（.spec.template.metadata.annotations）</span
                    >
                  </div>
                  <div class="wcf-row__body">
                    <div class="wcf-kv">
                      <div
                        v-for="(row, i) in podAnnotationRows"
                        :key="i"
                        class="wcf-kv__row"
                      >
                        <el-input v-model="row.key" />
                        <el-input v-model="row.value" />
                        <el-button text @click="dropRow(podAnnotationRows, i)">
                          删除
                        </el-button>
                      </div>
                      <el-button
                        class="wcf-add"
                        text
                        @click="addRow(podAnnotationRows)"
                      >
                        新增
                      </el-button>
                    </div>
                  </div>
                </div>
              </div>
            </el-tab-pane>

            <el-tab-pane class="wcf-cinfo" label="容器信息" name="container">
              <div class="wcf-tmpl__left">
                <el-button-group class="wcf-btngroup">
                  <el-button
                    class="wcf-btngroup__init"
                    @click="addContainer('init')"
                  >
                    添加初始化容器
                  </el-button>
                  <el-button
                    class="wcf-btngroup__work"
                    @click="addContainer('work')"
                  >
                    添加工作容器
                  </el-button>
                </el-button-group>
                <div class="wcf-clist">
                  <div
                    v-for="c in containers"
                    :key="c.key"
                    class="wcf-clist__item"
                    :class="{ 'is-active': c.key === activeKey }"
                    @click="activeKey = c.key"
                  >
                    <div class="wcf-clist__head">
                      <el-tag>
                        {{ c.kind === 'init' ? '初始化容器' : '工作容器' }}
                      </el-tag>
                      <el-button
                        circle
                        plain
                        size="small"
                        type="danger"
                        @click.stop="removeContainer(c.key)"
                      >
                        ×
                      </el-button>
                    </div>
                    <div class="wcf-clist__name">{{ c.name }}</div>
                    <div class="wcf-clist__img">{{ c.image }}</div>
                  </div>
                </div>
              </div>
              <div v-if="!activeContainer" class="wcf-empty">
                请先选择一个容器
              </div>
              <div v-else class="wcf-container">
                <div class="wcf-container__head">
                  <el-tag effect="dark">
                    {{
                      activeContainer.kind === 'init'
                        ? '初始化容器'
                        : '工作容器'
                    }}
                  </el-tag>
                  <span v-if="activeContainer.name" class="wcf-mono">
                    {{ activeContainer.name }}
                  </span>
                </div>
                <div class="wcf-form-item wcf-editor__name">
                  <div class="wcf-form-item__label is-required">名称</div>
                  <div class="wcf-form-item__content">
                    <el-input
                      v-model="activeContainer.name"
                      placeholder="请输入名称"
                    />
                  </div>
                </div>
                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.image">
                      <span class="wcf-row__title">容器镜像</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc">
                      <span>指定容器镜像及拉取镜像的方式。</span>
                    </div>
                    <div v-if="sections.image" class="wcf-row__body">
                      <div class="wcf-form-item">
                        <div class="wcf-form-item__label is-required">
                          镜像标签
                        </div>
                        <div class="wcf-form-item__content">
                          <el-input
                            v-model="activeContainer.image"
                            placeholder="示例：busybox 或 nginx:1.25.4 或 my.registry.com/myrepo/myimage:v1.0.0"
                          />
                        </div>
                      </div>
                      <div class="wcf-form-item">
                        <div class="wcf-form-item__label">镜像仓库密文</div>
                        <div class="wcf-form-item__content wcf-secret-row">
                          <el-select
                            v-model="activeContainer.imagePullSecret"
                            clearable
                            placeholder="如果对应镜像仓库为私有仓库，请选择对应的密文"
                          >
                            <el-option
                              v-for="secret in pullSecrets"
                              :key="secret"
                              :label="secret"
                              :value="secret"
                            />
                          </el-select>
                          <el-button
                            class="wcf-secret-add"
                            type="primary"
                            @click="quickSecretOpen = true"
                          >
                            新增
                          </el-button>
                        </div>
                      </div>
                      <div class="wcf-form-item">
                        <div class="wcf-form-item__label">镜像拉取策略</div>
                        <div class="wcf-form-item__content">
                          <el-radio-group
                            v-model="activeContainer.imagePullPolicy"
                          >
                            <el-radio value="Always">
                              始终拉取新镜像（Always）
                            </el-radio>
                            <el-radio value="IfNotPresent">
                              本地不存在时拉取镜像（IfNotPresent）
                            </el-radio>
                            <el-radio value="Never">
                              从不拉取镜像（Never）
                            </el-radio>
                          </el-radio-group>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.command">
                      <span class="wcf-row__title">命令/参数</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc">
                      <span>指定容器的命令/参数/工作路径。</span>
                    </div>
                    <div v-if="sections.command" class="wcf-row__body">
                      <div class="wcf-sub-label">工作目录</div>
                      <el-input
                        v-model="activeContainer.workingDir"
                        class="wcf-mono-input"
                        placeholder="容器内的工作路径，通常不填写（由镜像 WORKDIR 指定）"
                      />
                      <div class="wcf-sub-label">
                        命令（每行一个；填写后替代镜像 ENTRYPOINT/CMD）
                      </div>
                      <el-input
                        v-model="activeContainer.command"
                        :rows="2"
                        class="wcf-mono-input"
                        type="textarea"
                      />
                      <div class="wcf-sub-label">参数（每行一个）</div>
                      <el-input
                        v-model="activeContainer.args"
                        :rows="2"
                        class="wcf-mono-input"
                        type="textarea"
                      />
                    </div>
                  </div>
                </div>

                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.env">
                      <span class="wcf-row__title">环境变量</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc"><span>设置容器的环境变量</span></div>
                    <div v-if="sections.env" class="wcf-row__body">
                      <div
                        v-for="(envVar, ei) in activeContainer.env"
                        :key="`env${ei}`"
                        class="wcf-env__row"
                      >
                        <el-input v-model="envVar.name" placeholder="变量名" />
                        <el-select v-model="envVar.source">
                          <el-option label="值" value="value" />
                          <el-option label="字段引用" value="fieldRef" />
                          <el-option
                            label="资源字段"
                            value="resourceFieldRef"
                          />
                          <el-option
                            label="ConfigMap"
                            value="configMapKeyRef"
                          />
                          <el-option label="Secret" value="secretKeyRef" />
                        </el-select>
                        <el-input
                          v-if="envVar.source === 'value'"
                          v-model="envVar.value"
                          class="wcf-mono-input"
                          placeholder="值"
                        />
                        <el-select
                          v-else-if="envVar.source === 'fieldRef'"
                          v-model="envVar.refKey"
                          placeholder="字段路径"
                        >
                          <el-option
                            label="metadata.name"
                            value="metadata.name"
                          />
                          <el-option
                            label="metadata.namespace"
                            value="metadata.namespace"
                          />
                          <el-option
                            label="spec.nodeName"
                            value="spec.nodeName"
                          />
                          <el-option
                            label="spec.serviceAccountName"
                            value="spec.serviceAccountName"
                          />
                          <el-option
                            label="status.hostIP"
                            value="status.hostIP"
                          />
                          <el-option
                            label="status.podIP"
                            value="status.podIP"
                          />
                        </el-select>
                        <template
                          v-else-if="envVar.source === 'resourceFieldRef'"
                        >
                          <el-select
                            v-model="envVar.resource"
                            placeholder="资源字段"
                          >
                            <el-option label="limits.cpu" value="limits.cpu" />
                            <el-option
                              label="limits.memory"
                              value="limits.memory"
                            />
                            <el-option
                              label="requests.cpu"
                              value="requests.cpu"
                            />
                            <el-option
                              label="requests.memory"
                              value="requests.memory"
                            />
                          </el-select>
                          <el-input
                            v-model="envVar.divisor"
                            placeholder="除数（选填，如 1）"
                          />
                        </template>
                        <template v-else>
                          <el-select
                            v-model="envVar.refName"
                            filterable
                            placeholder="选择对象"
                          >
                            <el-option
                              v-for="option in envVar.source === 'secretKeyRef'
                                ? secretNames
                                : configMapNames"
                              :key="option"
                              :label="option"
                              :value="option"
                            />
                          </el-select>
                          <el-input v-model="envVar.refKey" placeholder="key" />
                        </template>
                        <el-button
                          text
                          @click="activeContainer.env.splice(ei, 1)"
                        >
                          删除
                        </el-button>
                      </div>
                      <el-button text @click="addEnv(activeContainer)">
                        添加名值对
                      </el-button>
                      <div
                        v-for="(envFrom, fi) in activeContainer.envFrom"
                        :key="`envFrom${fi}`"
                        class="wcf-env__row"
                      >
                        <el-select v-model="envFrom.type">
                          <el-option
                            label="配置字典引用"
                            value="configMapRef"
                          />
                          <el-option label="密文引用" value="secretRef" />
                        </el-select>
                        <el-select
                          v-model="envFrom.name"
                          filterable
                          placeholder="选择对象"
                        >
                          <el-option
                            v-for="option in envFrom.type === 'secretRef'
                              ? secretNames
                              : configMapNames"
                            :key="option"
                            :label="option"
                            :value="option"
                          />
                        </el-select>
                        <el-input
                          v-model="envFrom.prefix"
                          placeholder="映射到环境变量时，为 Key 增加前缀（选填）"
                        />
                        <el-button
                          text
                          @click="activeContainer.envFrom.splice(fi, 1)"
                        >
                          删除
                        </el-button>
                      </div>
                      <el-button text @click="addEnvFrom(activeContainer)">
                        从配置或密文导入
                      </el-button>
                    </div>
                  </div>
                </div>

                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.resources">
                      <span class="wcf-row__title">资源请求/限制</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc"><span>设置容器的资源需求</span></div>
                    <div v-if="sections.resources" class="wcf-row__body">
                      <div class="wcf-res__grid">
                        <label>
                          <span>CPU资源请求</span>
                          <el-input
                            v-model="activeContainer.resources.requestsCpu"
                            placeholder="100m 或者 0.1"
                          />
                        </label>
                        <label>
                          <span>CPU资源限制</span>
                          <el-input
                            v-model="activeContainer.resources.limitsCpu"
                            placeholder="1000m 或者 1"
                          />
                        </label>
                        <label>
                          <span>内存资源请求</span>
                          <el-input
                            v-model="activeContainer.resources.requestsMemory"
                            placeholder="128Mi"
                          />
                        </label>
                        <label>
                          <span>内存资源限制</span>
                          <el-input
                            v-model="activeContainer.resources.limitsMemory"
                            placeholder="256Mi"
                          />
                        </label>
                        <label>
                          <span>GPU 类型</span>
                          <el-select v-model="activeContainer.resources.gpu">
                            <el-option label="None" value="none" />
                            <el-option label="AMD" value="amd.com/gpu" />
                            <el-option label="NVIDIA" value="nvidia.com/gpu" />
                          </el-select>
                        </label>
                        <label>
                          <span>GPU 数量</span>
                          <el-input-number
                            v-model="activeContainer.resources.gpuCount"
                            :min="0"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.ports">
                      <span class="wcf-row__title">容器端口</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc"><span>设置容器的端口</span></div>
                    <div v-if="sections.ports" class="wcf-row__body">
                      <div
                        v-for="(port, pi) in activeContainer.ports"
                        :key="`port${pi}`"
                        class="wcf-port-row"
                      >
                        <el-input v-model="port.name" placeholder="端口名称" />
                        <el-select
                          v-model="port.protocol"
                          placeholder="TCP（默认）"
                        >
                          <el-option label="TCP（默认）" value="TCP" />
                          <el-option label="UDP" value="UDP" />
                          <el-option label="SCTP" value="SCTP" />
                        </el-select>
                        <el-input-number
                          v-model="port.containerPort"
                          :max="65535"
                          :min="1"
                          placeholder="容器端口"
                        />
                        <el-input-number
                          v-model="port.hostPort"
                          :max="65535"
                          :min="1"
                          placeholder="宿主机端口"
                        />
                        <el-button
                          text
                          @click="activeContainer.ports.splice(pi, 1)"
                        >
                          删除
                        </el-button>
                      </div>
                      <el-button
                        text
                        @click="addContainerPort(activeContainer)"
                      >
                        添加端口
                      </el-button>
                    </div>
                  </div>
                </div>

                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.health">
                      <span class="wcf-row__title">健康检查</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc">
                      <span>定时检查容器健康状况</span>
                    </div>
                    <div v-if="sections.health" class="wcf-row__body">
                      <div
                        v-for="entry in probesOf(activeContainer)"
                        :key="entry.label"
                        class="wcf-probe"
                      >
                        <div class="wcf-probe__head">
                          <span>{{ entry.label }}</span>
                          <el-switch v-model="entry.probe.enabled" />
                        </div>
                        <template v-if="entry.probe.enabled">
                          <el-radio-group v-model="entry.probe.type">
                            <el-radio value="httpGet">HTTP 请求</el-radio>
                            <el-radio value="exec">执行命令</el-radio>
                            <el-radio value="tcpSocket">TCP 端口</el-radio>
                          </el-radio-group>
                          <div
                            v-if="entry.probe.type === 'httpGet'"
                            class="wcf-probe__grid"
                          >
                            <label>
                              <span>路径</span>
                              <el-input v-model="entry.probe.path" />
                            </label>
                            <label>
                              <span>端口</span>
                              <el-input-number
                                v-model="entry.probe.port"
                                :max="65535"
                                :min="1"
                              />
                            </label>
                          </div>
                          <div
                            v-else-if="entry.probe.type === 'tcpSocket'"
                            class="wcf-probe__grid"
                          >
                            <label>
                              <span>端口</span>
                              <el-input-number
                                v-model="entry.probe.port"
                                :max="65535"
                                :min="1"
                              />
                            </label>
                          </div>
                          <el-input
                            v-else
                            v-model="entry.probe.command"
                            :rows="2"
                            class="wcf-mono-input"
                            placeholder="执行命令，每行一个参数"
                            type="textarea"
                          />
                          <div class="wcf-probe__grid">
                            <label>
                              <span>初始延迟（秒）</span>
                              <el-input-number
                                v-model="entry.probe.initialDelaySeconds"
                                :min="0"
                              />
                            </label>
                            <label>
                              <span>检查间隔（秒）</span>
                              <el-input-number
                                v-model="entry.probe.periodSeconds"
                                :min="1"
                              />
                            </label>
                            <label>
                              <span>超时（秒）</span>
                              <el-input-number
                                v-model="entry.probe.timeoutSeconds"
                                :min="1"
                              />
                            </label>
                            <label>
                              <span>失败阈值</span>
                              <el-input-number
                                v-model="entry.probe.failureThreshold"
                                :min="1"
                              />
                            </label>
                            <label>
                              <span>成功阈值</span>
                              <el-input-number
                                v-model="entry.probe.successThreshold"
                                :min="1"
                              />
                            </label>
                          </div>
                        </template>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.lifecycle">
                      <span class="wcf-row__title">生命周期回调</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc"><span>容器的生命周期回调</span></div>
                    <div v-if="sections.lifecycle" class="wcf-row__body">
                      <div
                        v-for="hookEntry in [
                          {
                            label: '启动后（postStart）',
                            hook: activeContainer.lifecycle.postStart,
                          },
                          {
                            label: '停止前（preStop）',
                            hook: activeContainer.lifecycle.preStop,
                          },
                        ]"
                        :key="hookEntry.label"
                        class="wcf-probe"
                      >
                        <div class="wcf-probe__head">
                          <span>{{ hookEntry.label }}</span>
                          <el-switch v-model="hookEntry.hook.enabled" />
                        </div>
                        <template v-if="hookEntry.hook.enabled">
                          <el-radio-group v-model="hookEntry.hook.type">
                            <el-radio value="exec">执行命令</el-radio>
                            <el-radio value="httpGet">HTTP 请求</el-radio>
                          </el-radio-group>
                          <el-input
                            v-if="hookEntry.hook.type === 'exec'"
                            v-model="hookEntry.hook.command"
                            :rows="2"
                            class="wcf-mono-input"
                            placeholder="执行命令，每行一个参数"
                            type="textarea"
                          />
                          <div v-else class="wcf-probe__grid">
                            <label>
                              <span>路径</span>
                              <el-input v-model="hookEntry.hook.path" />
                            </label>
                            <label>
                              <span>端口</span>
                              <el-input-number
                                v-model="hookEntry.hook.port"
                                :max="65535"
                                :min="1"
                              />
                            </label>
                          </div>
                        </template>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="wcf-row">
                  <div class="wcf-row__label">
                    <el-checkbox v-model="sections.security">
                      <span class="wcf-row__title">容器安全上下文</span>
                    </el-checkbox>
                  </div>
                  <div class="wcf-row__content">
                    <div class="wcf-desc">
                      <span
                        >安全上下文（Security
                        Context）可以限制不可信容器的行为，保护系统和其他容器不受其影响。</span
                      >
                    </div>
                    <div v-if="sections.security" class="wcf-row__body">
                      <div class="wcf-probe__grid">
                        <label class="wcf-vol__check">
                          <span>特权模式（privileged）</span>
                          <el-switch
                            v-model="activeContainer.securityContext.privileged"
                          />
                        </label>
                        <label class="wcf-vol__check">
                          <span>只读根文件系统</span>
                          <el-switch
                            v-model="
                              activeContainer.securityContext
                                .readOnlyRootFilesystem
                            "
                          />
                        </label>
                        <label class="wcf-vol__check">
                          <span>允许提权（allowPrivilegeEscalation）</span>
                          <el-switch
                            v-model="
                              activeContainer.securityContext
                                .allowPrivilegeEscalation
                            "
                          />
                        </label>
                        <label>
                          <span>运行用户（runAsUser）</span>
                          <el-input-number
                            v-model="activeContainer.securityContext.runAsUser"
                            :min="0"
                          />
                        </label>
                        <label>
                          <span>运行用户组（runAsGroup）</span>
                          <el-input-number
                            v-model="activeContainer.securityContext.runAsGroup"
                            :min="0"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </el-tab-pane>

            <el-tab-pane label="数据卷" name="volume">
              <div class="wcf-card">
                <div class="wcf-vol-title">数据卷</div>

                <template v-if="isStatefulSet">
                  <div
                    v-for="(template, ti) in volumeClaimTemplates"
                    :key="`vct${ti}`"
                    class="wcf-vol"
                  >
                    <div class="wcf-vol__head">
                      <el-input
                        v-model="template.name"
                        class="wcf-mono-input"
                        placeholder="数据卷名称"
                      />
                      <el-tag>存储卷声明模板</el-tag>
                      <el-button text @click="removeVolumeClaimTemplate(ti)">
                        删除
                      </el-button>
                    </div>
                    <div class="wcf-vol__grid">
                      <label>
                        <span>存储类</span>
                        <el-select
                          v-model="template.storageClassName"
                          filterable
                          placeholder="请选择存储类"
                        >
                          <el-option
                            v-for="sc in storageClasses"
                            :key="sc"
                            :label="sc"
                            :value="sc"
                          />
                        </el-select>
                      </label>
                      <label>
                        <span>分配模式</span>
                        <el-radio-group model-value="Dynamic" disabled>
                          <el-radio value="Dynamic">动态分配</el-radio>
                        </el-radio-group>
                      </label>
                      <label>
                        <span>卷类型</span>
                        <el-radio-group v-model="template.volumeMode">
                          <el-radio value="Filesystem">文件系统</el-radio>
                          <el-radio value="Block">存储块</el-radio>
                        </el-radio-group>
                      </label>
                      <label>
                        <span>读写模式</span>
                        <el-select v-model="template.accessModes" multiple>
                          <el-option
                            label="只能被单节点读写"
                            value="ReadWriteOnce"
                          />
                          <el-option
                            label="可被多节点只读"
                            value="ReadOnlyMany"
                          />
                          <el-option
                            label="可被多节点读写"
                            value="ReadWriteMany"
                          />
                          <el-option
                            label="被单个容器组读写"
                            value="ReadWriteOncePod"
                          />
                        </el-select>
                      </label>
                      <label>
                        <span>需求容量</span>
                        <el-input
                          v-model="template.storage"
                          class="wcf-mono-input"
                          placeholder="例如： 2Gi, 2000Mi, 2GB, 2000MB 等"
                        />
                      </label>
                    </div>
                  </div>
                  <div class="wcf-vol__actions">
                    <el-button
                      text
                      type="primary"
                      @click="addVolumeClaimTemplate"
                    >
                      添加存储卷声明模板
                    </el-button>
                  </div>
                </template>

                <div
                  v-for="(volume, vi) in volumes"
                  :key="`vol${vi}`"
                  class="wcf-vol"
                >
                  <div class="wcf-vol__head">
                    <el-input
                      v-model="volume.name"
                      class="wcf-mono-input"
                      placeholder="数据卷名称"
                    />
                    <el-select v-model="volume.type" placeholder="请选择类型">
                      <el-option
                        label="存储卷声明"
                        value="persistentVolumeClaim"
                      />
                      <el-option label="EmptyDir" value="emptyDir" />
                      <el-option label="宿主机路径" value="hostPath" />
                      <el-option label="NFS" value="nfs" />
                      <el-option label="配置字典" value="configMap" />
                      <el-option label="密文" value="secret" />
                      <el-option label="投影" value="projected" />
                    </el-select>
                    <el-button text @click="removeVolume(vi)">删除</el-button>
                  </div>

                  <div
                    v-if="volume.type === 'persistentVolumeClaim'"
                    class="wcf-vol__grid"
                  >
                    <label>
                      <span>存储卷声明</span>
                      <div class="wcf-secret-row">
                        <el-select
                          v-model="volume.pvcName"
                          filterable
                          placeholder="请选择"
                        >
                          <el-option
                            v-for="option in pvcNames"
                            :key="option"
                            :label="option"
                            :value="option"
                          />
                        </el-select>
                        <el-button text @click="openPvcDialog(volume)">
                          新增
                        </el-button>
                      </div>
                    </label>
                  </div>

                  <div
                    v-else-if="volume.type === 'hostPath'"
                    class="wcf-vol__grid"
                  >
                    <label>
                      <span>宿主机路径</span>
                      <el-input
                        v-model="volume.hostPathPath"
                        class="wcf-mono-input"
                      />
                    </label>
                    <label>
                      <span>类型</span>
                      <el-select v-model="volume.hostPathType" clearable>
                        <el-option label="default" value="" />
                        <el-option
                          label="DirectoryOrCreate"
                          value="DirectoryOrCreate"
                        />
                        <el-option label="Directory" value="Directory" />
                        <el-option label="FileOrCreate" value="FileOrCreate" />
                        <el-option label="File" value="File" />
                        <el-option label="Socket" value="Socket" />
                        <el-option label="CharDevice" value="CharDevice" />
                        <el-option label="BlockDevice" value="BlockDevice" />
                      </el-select>
                    </label>
                  </div>

                  <div v-else-if="volume.type === 'nfs'" class="wcf-vol__grid">
                    <label>
                      <span>server</span>
                      <el-input
                        v-model="volume.nfsServer"
                        class="wcf-mono-input"
                      />
                    </label>
                    <label>
                      <span>path</span>
                      <el-input
                        v-model="volume.nfsPath"
                        class="wcf-mono-input"
                      />
                    </label>
                    <label class="wcf-vol__check">
                      <span>readOnly</span>
                      <el-switch v-model="volume.nfsReadOnly" />
                    </label>
                  </div>

                  <div
                    v-else-if="volume.type === 'configMap'"
                    class="wcf-vol__grid"
                  >
                    <label>
                      <span>配置字典名称</span>
                      <el-select
                        v-model="volume.configMapName"
                        filterable
                        placeholder="请选择"
                      >
                        <el-option
                          v-for="option in configMapNames"
                          :key="option"
                          :label="option"
                          :value="option"
                        />
                      </el-select>
                    </label>
                    <label class="wcf-vol__check">
                      <span>optional</span>
                      <el-switch v-model="volume.configMapOptional" />
                    </label>
                    <label>
                      <span>defaultMode</span>
                      <el-input-number v-model="volume.defaultMode" :min="0" />
                    </label>
                    <div class="wcf-vol__items">
                      <div
                        v-for="(item, ii) in volume.items"
                        :key="ii"
                        class="wcf-kv__row"
                      >
                        <el-input v-model="item.key" placeholder="key" />
                        <el-input v-model="item.path" placeholder="path" />
                        <el-input-number
                          v-model="item.mode"
                          :max="511"
                          :min="0"
                          placeholder="权限 420"
                        />
                        <el-button
                          text
                          @click="removeVolumeItem(volume.items, ii)"
                        >
                          删除
                        </el-button>
                      </div>
                      <el-button text @click="addVolumeItem(volume.items)">
                        添加条目
                      </el-button>
                    </div>
                  </div>

                  <div
                    v-else-if="volume.type === 'secret'"
                    class="wcf-vol__grid"
                  >
                    <label>
                      <span>密文名称</span>
                      <el-select
                        v-model="volume.secretName"
                        filterable
                        placeholder="请选择"
                      >
                        <el-option
                          v-for="option in secretNames"
                          :key="option"
                          :label="option"
                          :value="option"
                        />
                      </el-select>
                    </label>
                    <label class="wcf-vol__check">
                      <span>optional</span>
                      <el-switch v-model="volume.secretOptional" />
                    </label>
                    <label>
                      <span>defaultMode</span>
                      <el-input-number v-model="volume.defaultMode" :min="0" />
                    </label>
                    <div class="wcf-vol__items">
                      <div
                        v-for="(item, ii) in volume.items"
                        :key="ii"
                        class="wcf-kv__row"
                      >
                        <el-input v-model="item.key" placeholder="key" />
                        <el-input v-model="item.path" placeholder="path" />
                        <el-input-number
                          v-model="item.mode"
                          :max="511"
                          :min="0"
                          placeholder="权限 420"
                        />
                        <el-button
                          text
                          @click="removeVolumeItem(volume.items, ii)"
                        >
                          删除
                        </el-button>
                      </div>
                      <el-button text @click="addVolumeItem(volume.items)">
                        添加条目
                      </el-button>
                    </div>
                  </div>
                  <div
                    v-else-if="volume.type === 'projected'"
                    class="wcf-vol__grid"
                  >
                    <div class="wcf-vol__items">
                      <div
                        v-for="(source, si) in volume.projectedSources"
                        :key="si"
                        class="wcf-proj"
                      >
                        <div class="wcf-proj__row">
                          <el-select
                            v-model="source.type"
                            @change="onProjectedSourceTypeChange(source)"
                          >
                            <el-option label="配置字典" value="configMap" />
                            <el-option label="密文" value="secret" />
                            <el-option
                              label="服务账号令牌"
                              value="serviceAccountToken"
                            />
                            <el-option label="下行接口" value="downwardAPI" />
                          </el-select>
                          <template
                            v-if="
                              source.type === 'configMap' ||
                              source.type === 'secret'
                            "
                          >
                            <el-select
                              v-model="source.name"
                              filterable
                              placeholder="选择对象"
                            >
                              <el-option
                                v-for="option in source.type === 'secret'
                                  ? secretNames
                                  : configMapNames"
                                :key="option"
                                :label="option"
                                :value="option"
                              />
                            </el-select>
                            <el-switch
                              v-model="source.optional"
                              active-text="optional"
                              inline-prompt
                            />
                          </template>
                          <template
                            v-else-if="source.type === 'serviceAccountToken'"
                          >
                            <el-input
                              v-model="source.path"
                              placeholder="挂载路径"
                            />
                            <el-input
                              v-model="source.audience"
                              placeholder="audience（选填）"
                            />
                            <el-input-number
                              v-model="source.expirationSeconds"
                              :min="0"
                              placeholder="过期秒数"
                            />
                          </template>
                          <template v-else>
                            <span class="wcf-hint">
                              下行接口：字段路径 → 挂载路径
                            </span>
                          </template>
                          <el-button
                            text
                            @click="volume.projectedSources.splice(si, 1)"
                          >
                            删除
                          </el-button>
                        </div>
                        <div
                          v-if="source.type === 'downwardAPI'"
                          class="wcf-vol__items"
                        >
                          <div
                            v-for="(item, ii) in source.items"
                            :key="ii"
                            class="wcf-kv__row"
                          >
                            <el-input
                              v-model="item.key"
                              placeholder="字段路径，如 metadata.name"
                            />
                            <el-input v-model="item.path" placeholder="path" />
                            <el-input-number
                              v-model="item.mode"
                              :max="511"
                              :min="0"
                              placeholder="权限 420"
                            />
                            <el-button text @click="source.items.splice(ii, 1)">
                              删除
                            </el-button>
                          </div>
                          <el-button
                            text
                            @click="addProjectedSourceItem(source)"
                          >
                            添加条目
                          </el-button>
                        </div>
                        <div
                          v-if="
                            source.type === 'configMap' ||
                            source.type === 'secret'
                          "
                          class="wcf-vol__items"
                        >
                          <div
                            v-for="(item, ii) in source.items"
                            :key="ii"
                            class="wcf-kv__row"
                          >
                            <el-input v-model="item.key" placeholder="key" />
                            <el-input v-model="item.path" placeholder="path" />
                            <el-input-number
                              v-model="item.mode"
                              :max="511"
                              :min="0"
                              placeholder="权限 420"
                            />
                            <el-button text @click="source.items.splice(ii, 1)">
                              删除
                            </el-button>
                          </div>
                          <el-button
                            text
                            @click="addProjectedSourceItem(source)"
                          >
                            添加条目
                          </el-button>
                        </div>
                      </div>
                      <el-button text @click="addProjectedSource(volume)">
                        添加投影源
                      </el-button>
                    </div>
                  </div>

                  <div v-else class="wcf-note">
                    EmptyDir：随容器组生命周期创建的空目录。
                  </div>
                </div>

                <div class="wcf-vol__actions">
                  <el-button text type="primary" @click="addVolume">
                    添加数据卷
                  </el-button>
                </div>
              </div>

              <div class="wcf-card wcf-card--gap">
                <div class="wcf-vol-title">挂载数据卷到容器</div>
                <div v-if="containers.length === 0" class="wcf-empty">
                  请先选择一个容器
                </div>
                <div
                  v-for="container in containers"
                  :key="`m${container.key}`"
                  class="wcf-mount"
                >
                  <div class="wcf-mount__head">
                    <span class="wcf-mono">{{
                      container.name || '（未命名）'
                    }}</span>
                    <el-tag>
                      {{
                        container.kind === 'init' ? '初始化容器' : '工作容器'
                      }}
                    </el-tag>
                  </div>
                  <div
                    v-for="(mount, mi) in container.volumeMounts"
                    :key="mi"
                    class="wcf-mount__row"
                  >
                    <el-select v-model="mount.name" placeholder="数据卷名称">
                      <el-option
                        v-for="option in volumeNameOptions"
                        :key="option"
                        :label="option"
                        :value="option"
                      />
                    </el-select>
                    <el-input
                      v-model="mount.mountPath"
                      class="wcf-mono-input"
                      placeholder="挂载到容器内路径，例如 /data"
                    />
                    <el-switch
                      v-model="mount.readOnly"
                      active-text="只读"
                      inactive-text="读写"
                      inline-prompt
                    />
                    <el-select
                      v-model="mount.mountPropagation"
                      clearable
                      placeholder="默认为 None"
                    >
                      <el-option label="None" value="None" />
                      <el-option
                        label="HostToContainer"
                        value="HostToContainer"
                      />
                      <el-option label="Bidirectional" value="Bidirectional" />
                    </el-select>
                    <div class="wcf-mount__sub">
                      <el-switch
                        v-model="mount.useSubPathExpr"
                        active-text="表达式"
                        inactive-text="固定路径"
                        inline-prompt
                      />
                      <el-input
                        v-if="!mount.useSubPathExpr"
                        v-model="mount.subPath"
                        placeholder="（选填）subPath"
                      />
                      <el-input
                        v-else
                        v-model="mount.subPathExpr"
                        placeholder="（选填）subPathExpr，$(VAR_NAME) 将被替换"
                      />
                    </div>
                    <el-button text @click="removeMount(container, mi)">
                      删除
                    </el-button>
                  </div>
                  <div class="wcf-vol__actions">
                    <el-button text type="primary" @click="addMount(container)">
                      添加挂载
                    </el-button>
                  </div>
                </div>
              </div>
            </el-tab-pane>

            <el-tab-pane label="容器组" name="group">
              <div v-if="containers.length === 0" class="wcf-empty">
                请先选择一个容器
              </div>
              <div v-else class="wcf-list">
                <div
                  v-for="c in containers"
                  :key="c.key"
                  class="wcf-list__item"
                  :class="{ 'is-active': c.key === activeKey }"
                  @click="activeKey = c.key"
                >
                  <span class="wcf-list__kind">
                    {{ c.kind === 'init' ? '初始化容器' : '工作容器' }}
                  </span>
                  <span class="wcf-mono">{{ c.name || '（未命名）' }}</span>
                  <span class="wcf-list__img">{{
                    c.image || '（未填镜像）'
                  }}</span>
                  <el-button text @click.stop="removeContainer(c.key)">
                    删除
                  </el-button>
                </div>
              </div>
            </el-tab-pane>
          </el-tabs>
        </div>
      </el-tab-pane>
    </el-tabs>

    <ImagePullSecretDialog
      v-model="quickSecretOpen"
      :cluster-id="info.clusterId"
      :namespace="info.namespace"
      @created="onSecretCreated"
    />

    <PvcQuickCreateDialog
      v-model="quickPvcOpen"
      :cluster-id="info.clusterId"
      :namespace="info.namespace"
      :storage-classes="storageClasses"
      @created="onPvcCreated"
    />
  </div>
</template>

<style src="../styles/create-form.css"></style>
