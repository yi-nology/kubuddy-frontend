<script setup lang="ts">
import type { OwnerRef } from './detailHelpers';

/**
 * 通用 K8s 资源详情页。
 *
 * 结构对齐原版（kuboard v4.3.7.1 前端 bundle，K8sPageFormView-CPmXjxrf.js）：
 *   面包屑 → 对象身份（名称 + 集群/名称空间 + 归属链接）→ 顶部动作（删除）
 *   → 三态页签 详情 / YAML / 关联资源（URL 参数 kb-tab-name）
 *   → 详情底部「K8S事件 (N)」。
 *
 * 路由形如 /k8s/:clusterId/{api|group}/:version[/namespaces/:ns]/:resource/:name
 * ⇒ 从路径反解 (apiGroup, resource, namespace, name, version)。
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { getCluster, getPodCountOnNodes } from '#/api/core/cluster';
import {
  k8sDeletePath,
  k8sGetPath,
  k8sPatchPath,
  k8sPostPath,
  k8sPutPath,
} from '#/api/core/k8s';
import { metricsServerNodes } from '#/api/core/metrics';
import { formatRelativeTime } from '#/utils/diagnostics-format';

import { resolveBatchScope } from './batchExec';
import ConfigDataBlock from './components/ConfigDataBlock.vue';
import CronJobJobs from './components/CronJobJobs.vue';
import DebugContainerDialog from './components/DebugContainerDialog.vue';
import DeleteK8sObjectDialog from './components/DeleteK8sObjectDialog.vue';
import IngressDetailBlocks from './components/IngressDetailBlocks.vue';
import MetricsPanel from './components/MetricsPanel.vue';
import NodeDetailBlocks from './components/NodeDetailBlocks.vue';
import NodeDrainDialog from './components/NodeDrainDialog.vue';
import NodeShellDialog from './components/NodeShellDialog.vue';
import PodBatchExecDialog from './components/PodBatchExecDialog.vue';
import PodConditionTimeline from './components/PodConditionTimeline.vue';
import PodContainerCards from './components/PodContainerCards.vue';
import PodFilesDialog from './components/PodFilesDialog.vue';
import PodsRootCard from './components/PodsRootCard.vue';
import RelationGraph from './components/RelationGraph.vue';
import RestartWorkloadDialog from './components/RestartWorkloadDialog.vue';
import ServiceDetailBlocks from './components/ServiceDetailBlocks.vue';
import ServiceProxyDialog from './components/ServiceProxyDialog.vue';
import StatefulSetRevisions from './components/StatefulSetRevisions.vue';
import UpdateImageTagDialog from './components/UpdateImageTagDialog.vue';
import WorkloadNetworkPanel from './components/WorkloadNetworkPanel.vue';
import WorkloadReplicaSets from './components/WorkloadReplicaSets.vue';
import WorkloadRevisions from './components/WorkloadRevisions.vue';
import WorkloadStatusStrip from './components/WorkloadStatusStrip.vue';
import YamlEditorDialog from './components/YamlEditorDialog.vue';
import YamlViewer from './components/YamlViewer.vue';
import {
  conditionRows,
  containerRows,
  DETAIL_TAB_LABELS,
  detailTabsOf,
  eventRows,
  eventsPath,
  kindToResource,
  metaFinalizers,
  metaKvEntries,
  metaTechRows,
  objectApiPath,
  objectYaml,
  ownerApiPath,
  ownerDetailRoute,
  ownerRefs,
  parseDetailTarget,
  parseYamlObject,
  resolveDetailTab,
} from './detailHelpers';
import { hideDetailTabs, showDetailTabs } from './detailTabs';
import { kindLabel } from './kindNames';
import { parseQuantity } from './quantity';

defineOptions({ name: 'K8sResourceDetail' });

const route = useRoute();
const router = useRouter();

const loading = ref(false);
const error = ref('');
const detail = ref<any>(null);
/** 集群显示名（原版头部「Cluster Name」取响应头 kb-cluster-name，这里取集群登记名）。 */
const clusterName = ref('');

/**
 * 取对象失败时的「错误信息」面板（原版 43 实测：对象不存在时仍渲染
 * 请求 Method / 请求 URL / 响应状态 / 响应时间 / 错误消息 / 错误描述 / TRACE ID，
 * 而不是空白页）。此前复刻只弹一条 el-alert，正文区整片空白。
 */
const errorInfo = ref<null | {
  description: string;
  message: string;
  method: string;
  status: string;
  time: string;
  traceId: string;
  url: string;
}>(null);

/** 对象定位信息（params 优先，路径兜底）。 */
const target = computed(() =>
  parseDetailTarget(route.path, route.params as Record<string, string>),
);

/** 对象的 apiserver 路径（不含 /k8s-api 前缀）。 */
const objectPath = computed(() => objectApiPath(target.value));

/** 列表页路径（面包屑与删除后的回跳目标）。 */
const listPath = computed(() => {
  const { apiGroup, clusterId, namespace, resource, version } = target.value;
  if (!clusterId || !resource) return '';
  const groupSeg = apiGroup || 'api';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s/${clusterId}/${groupSeg}/${version}${ns}/${resource}`;
});

/** 资源中文名（i18n 词典缺键时回落键名，与原版一致）。 */
const resourceLabel = computed(() =>
  kindLabel(target.value.apiGroup, target.value.resource),
);

/** 当前页签（URL 参数 kb-tab-name，非法值回落 detail）。 */
const tab = computed(() => resolveDetailTab(route.query['kb-tab-name']));

/**
 * 页签列表（按原版动态判定：apps 组的三种工作负载才有「网络」页签，
 * 且 network 插在 yaml 之前）。
 */
const detailTabs = computed(() =>
  detailTabsOf(target.value.apiGroup, target.value.resource).map((name) => ({
    label: DETAIL_TAB_LABELS[name],
    name,
  })),
);

// ---------------------------------------------------------------------------
// 工作负载：发布进度 / 版本历史 / 副本集 / 网络关系
// ---------------------------------------------------------------------------

/** 是否是工作负载（apps 组的三种）。 */
const isWorkload = computed(
  () =>
    target.value.apiGroup === 'apps' &&
    ['daemonsets', 'deployments', 'statefulsets'].includes(
      target.value.resource,
    ),
);

/**
 * 头部副本数步进器（原版 Deployment/StatefulSet 详情头部的 `2 / 2 ▲▼`）。
 *
 * 原版口径：只对**可伸缩**工作负载出现（deployments / statefulsets）；
 * 左侧是就绪数，右侧是期望副本数；上下箭头各 ±1，走 scale 子资源的 PATCH。
 * DaemonSet 没有 spec.replicas（副本数由节点数决定）⇒ 不出现。
 */
const canScale = computed(
  () =>
    target.value.apiGroup === 'apps' &&
    ['deployments', 'statefulsets'].includes(target.value.resource),
);

/** 期望副本数（spec.replicas）。 */
const scaleDesired = computed(() => Number(detail.value?.spec?.replicas ?? 0));
/** 就绪副本数（status.readyReplicas；未就绪时为 undefined ⇒ 0）。 */
const scaleReady = computed(() =>
  Number(detail.value?.status?.readyReplicas ?? 0),
);
/** 伸缩请求进行中。 */
const scaling = ref(false);

/**
 * 伸缩到指定副本数（PATCH scale 子资源）。
 *
 * 原版走 `PATCH .../scale`（body 只带 spec.replicas），这样不会像 PUT 整对象那样
 * 覆盖并发修改；这里逐字对齐。成功后就地刷新对象（发布进度条随之更新）。
 */
async function scaleTo(next: number) {
  const { clusterId, name, namespace, resource } = target.value;
  if (!clusterId || !namespace || !name) return;
  const replicas = Math.max(0, Math.trunc(next));
  scaling.value = true;
  try {
    await k8sPatchPath(
      clusterId,
      `/apis/apps/v1/namespaces/${namespace}/${resource}/${encodeURIComponent(name)}/scale`,
      { spec: { replicas } },
    );
    ElMessage.success(`已伸缩到 ${replicas} 个副本`);
    await load();
  } catch (error_) {
    const message = (error_ as any)?.message;
    ElMessage.error(message ?? '伸缩失败');
  } finally {
    scaling.value = false;
  }
}

/** 该命名空间的副本集（原始 apiserver 响应）。 */
const replicaSets = ref<any[]>([]);
/** 该命名空间的容器组（原始 apiserver 响应）。 */
const workloadPods = ref<any[]>([]);
/** 该命名空间的 Service。 */
const networkServices = ref<any[]>([]);
/** 该命名空间的 Endpoints。 */
const networkEndpoints = ref<any[]>([]);
/** 网络面板加载中。 */
const networkLoading = ref(false);
/** 回滚中。 */
const rollingBack = ref(false);

/**
 * 拉取副本集（工作负载详情要用）。
 *
 * 原版取数（ReplicaSets.js 的 refresh()）：
 *   GET apps/v1 replicasets?labelSelector=<workload 的 selector>
 * 然后**再按 ownerReferences 里 workload 的 uid 过滤**——只靠 labelSelector
 * 会把同标签的其它 workload 的副本集也拉进来。
 */
async function loadReplicaSets() {
  const { clusterId, namespace } = target.value;
  if (!clusterId || !namespace || !isWorkload.value) return;
  const selector = detail.value?.spec?.selector?.matchLabels ?? {};
  const labelSelector = Object.keys(selector)
    .map((k) => `${k}=${selector[k]}`)
    .join(',');
  try {
    const res: any = await k8sGetPath(
      clusterId,
      `/apis/apps/v1/namespaces/${namespace}/replicasets${labelSelector ? `?labelSelector=${encodeURIComponent(labelSelector)}` : ''}`,
    );
    replicaSets.value = res?.items ?? [];
  } catch {
    replicaSets.value = [];
  }
}

/** 拉取该命名空间的容器组（副本集明细要按选择器匹配）。 */
async function loadWorkloadPods() {
  const { clusterId, namespace } = target.value;
  if (!clusterId || !namespace) return;
  if (!isWorkload.value && !isStatefulSet.value && !isDaemonSet.value) return;
  try {
    const res: any = await k8sGetPath(
      clusterId,
      `/api/v1/namespaces/${namespace}/pods`,
    );
    workloadPods.value = res?.items ?? [];
  } catch {
    workloadPods.value = [];
  }
}

/** 拉取网络关系数据（Service / Endpoints）。 */
async function loadNetwork() {
  const { clusterId, namespace } = target.value;
  if (!clusterId || !namespace || !isWorkload.value) return;
  networkLoading.value = true;
  try {
    const [svc, ep] = await Promise.all([
      k8sGetPath(clusterId, `/api/v1/namespaces/${namespace}/services`).catch(
        () => null,
      ),
      k8sGetPath(clusterId, `/api/v1/namespaces/${namespace}/endpoints`).catch(
        () => null,
      ),
    ]);
    networkServices.value = svc?.items ?? [];
    networkEndpoints.value = ep?.items ?? [];
  } finally {
    networkLoading.value = false;
  }
}

/** 拉取对象，然后拉事件。 */
async function load() {
  const { clusterId, name, resource } = target.value;
  if (!clusterId || !resource || !name) {
    error.value = '路由参数不完整';
    return;
  }
  loading.value = true;
  error.value = '';
  errorInfo.value = null;
  try {
    detail.value = await k8sGetPath(clusterId, objectPath.value);
    await Promise.all([
      loadClusterName(),
      loadEvents(),
      loadOwnerChain(),
      loadReplicaSets(),
      loadWorkloadPods(),
      loadNetwork(),
      loadServiceEndpoints(),
      loadNodeDetail(),
      loadControllerRevisions(),
      loadJobPods(),
    ]);
  } catch (error_: any) {
    error.value = error_?.message ?? '加载失败';
    detail.value = null;
    // 错误详情：口径对齐原版错误页（状态码取 HTTP 状态或 k8s Status.code）。
    const body = error_?.data ?? null;
    errorInfo.value = {
      description: body ? JSON.stringify(body, null, 2) : '-',
      message: String(
        (body && (body.message ?? body.reason)) ?? error_?.message ?? '',
      ),
      method: 'GET',
      status: String(error_?.status ?? error_?.code ?? '-'),
      time: new Date().toISOString(),
      // 原版显示后端 trace id；复刻侧该 id 由请求头生成、异常里不带回，按原样留空。
      traceId: '-',
      url: objectPath.value,
    };
  } finally {
    loading.value = false;
  }
}

/** 集群名称（失败不影响主流程，头部退化为 id）。 */
async function loadClusterName() {
  if (clusterName.value) return;
  try {
    const cluster: any = await getCluster(target.value.clusterId);
    const body = cluster?.data ?? cluster;
    clusterName.value = String(
      body?.clusterName ?? body?.name ?? body?.metadata?.name ?? '',
    );
  } catch {
    clusterName.value = '';
  }
}

// ---------------------------------------------------------------------------
// 基础字段（原版详情页的身份块）
// ---------------------------------------------------------------------------

/**
 * 身份块字段。
 *
 * 原版实测（prod-home，Pod 详情页的 `el-descriptions__table` 首行文本）：
 * `集群 home-k8s · 名称空间 bianque · 名称 <name> · 创建时间 4 小时前 · 类型 Pod / pods`
 * ⇒ 本仓按同一顺序与同一组标签渲染（创建时间保留原始时间戳，未做相对时间换算）。
 */
const rows = computed(() => {
  const obj = detail.value;
  if (!obj) return [];
  const meta = obj.metadata ?? {};
  return [
    { label: '集群', value: clusterName.value || target.value.clusterId },
    { label: '名称空间', value: meta.namespace || '-' },
    { label: '名称', value: meta.name ?? '' },
    {
      label: '创建时间',
      value: meta.creationTimestamp
        ? formatRelativeTime(meta.creationTimestamp)
        : '',
    },
    {
      label: '类型',
      value: `${obj.kind ?? ''} / ${target.value.resource}`,
    },
  ] as { label: string; value: string }[];
});

/**
 * 元信息的「更多细节」块（原版 K8sMetadata 的口径）。
 *
 * 原版逐字：
 *   · 折叠态只有一个「更多细节」按钮（**默认收起**）；
 *   · 展开后依次是 UID / resourceVersion / generation、
 *     标签块、注解块（默认各显示前 3 条，超过给「展开全部 N 项」）。
 * 本仓额外保留「API 版本」一行（原版的类型行只展示 kind + resource）。
 */
const techExpanded = ref(false);

/** 标签是否展开全部。 */
const showAllLabels = ref(false);

/** 注解是否展开全部。 */
const showAllAnnotations = ref(false);

/** 技术字段行（UID / 资源版本 / 代数 / API 版本）。 */
const techRows = computed(() => metaTechRows(detail.value));

/** 标签键值对。 */
const labelEntries = computed(() => metaKvEntries(detail.value, 'labels'));

/** 注解键值对。 */
const annotationEntries = computed(() =>
  metaKvEntries(detail.value, 'annotations'),
);

/** finalizers（原版 metadata.finalizers 的标签组，空则不渲染）。 */
const finalizers = computed(() => metaFinalizers(detail.value));

/** 展示的标签（原版默认前 3 条）。 */
const shownLabels = computed(() =>
  showAllLabels.value ? labelEntries.value : labelEntries.value.slice(0, 3),
);

/** 展示的注解（原版默认前 3 条）。 */
const shownAnnotations = computed(() =>
  showAllAnnotations.value
    ? annotationEntries.value
    : annotationEntries.value.slice(0, 3),
);

// ---------------------------------------------------------------------------
// 结构化区块（容器 / 条件 / 卷）
// ---------------------------------------------------------------------------

const containers = computed(() => containerRows(detail.value));
const conditions = computed(() => conditionRows(detail.value));

// ---------------------------------------------------------------------------
// 页签：详情 / YAML / 关联资源
// ---------------------------------------------------------------------------

/** YAML 文本（只读视图，原版 dump 缩进 2）。 */
const yamlText = computed(() => objectYaml(detail.value));

/** 切换页签：写回 URL（原版 router.replace + kb-tab-name）。 */
function switchTab(name: number | string) {
  const next = String(name);
  if (next === tab.value) return;
  router.replace({
    query: {
      ...route.query,
      'kb-tab-name': next,
    },
  });
}

// ---- 关联资源 ----

/** 归属链（ownerReferences，controller 优先）。 */
const owners = computed(() =>
  ownerRefs(detail.value).map((owner) => ({
    ...owner,
    route: ownerDetailRoute(target.value.clusterId, owner),
  })),
);

/**
 * 归属链（逐层上溯，最多 4 跳）。
 *
 * 原版头部展示的是**最顶层**归属：Pod 详情页实测文案是
 * 「查看归属的 deployments kuboard-go」（而不是它的直接 owner replicasets）。
 */
const ownerChain = ref<OwnerRef[]>([]);

/** 头部展示的归属 = 链尾（最顶层）；链为空则退回直接 owner。 */
const primaryOwner = computed(
  () => ownerChain.value.at(-1) ?? owners.value[0] ?? null,
);

/** 头部归属链接的文案：原版模板是 `查看归属的 {kind} {name}`，kind 传的是复数 resource。 */
const primaryOwnerText = computed(() => {
  const owner = primaryOwner.value;
  if (!owner) return '';
  return `查看归属的 ${kindToResource(owner.kind)} ${owner.name}`;
});

/** 头部归属链接的目标路由。 */
const primaryOwnerRoute = computed(() =>
  primaryOwner.value
    ? ownerDetailRoute(target.value.clusterId, primaryOwner.value)
    : null,
);

/** 归属链的展示（由近及远）。 */
const ownerChainRoutes = computed(() =>
  ownerChain.value.map((owner) => ({
    ...owner,
    route: ownerDetailRoute(target.value.clusterId, owner),
  })),
);

/** 逐层取归属对象（失败即止，不影响主流程）。 */
async function loadOwnerChain() {
  const chain: OwnerRef[] = [];
  let current = detail.value;
  for (let hop = 0; hop < 4; hop++) {
    const [owner] = ownerRefs(current);
    if (!owner) break;
    chain.push(owner);
    const apiPath = ownerApiPath(owner, target.value.namespace);
    if (!apiPath) break;
    try {
      current = await k8sGetPath(target.value.clusterId, apiPath);
    } catch {
      break;
    }
  }
  ownerChain.value = chain;
}

/** 派生对象（工作负载 ⇒ 标签选择器命中的容器组）。 */
const derivedPods = ref<any[]>([]);
const derivedLoading = ref(false);

/** 工作负载的标签选择器（Deployment/ReplicaSet/StatefulSet/DaemonSet/Job）。 */
const podSelector = computed<null | string>(() => {
  const selector = detail.value?.spec?.selector;
  const labels: Record<string, string> = selector?.matchLabels ?? {};
  const keys = Object.keys(labels);
  if (keys.length === 0) return null;
  return keys.map((k) => `${k}=${labels[k]}`).join(',');
});

/** 关联页签里可点击的派生对象查询（按需加载，避免每次进页面都多打一次列表）。 */
async function loadDerivedPods() {
  if (derivedLoading.value || !podSelector.value) return;
  const { clusterId, namespace } = target.value;
  if (!clusterId || !namespace) return;
  derivedLoading.value = true;
  try {
    const res: any = await k8sGetPath(
      clusterId,
      `/api/v1/namespaces/${namespace}/pods?labelSelector=${encodeURIComponent(
        podSelector.value,
      )}`,
    );
    derivedPods.value = res?.items ?? [];
  } catch {
    derivedPods.value = [];
  } finally {
    derivedLoading.value = false;
  }
}

/** 节点关联（容器组 ⇒ 所在节点）。 */
const podNodeName = computed(() => String(detail.value?.spec?.nodeName ?? ''));

/**
 * 容器组专属字段块（原版第二个 `el-descriptions` 的首行文本实测：
 * `所在节点 rpi5-022 (10.10.10.22) · 容器组IP 10.44.1.151 · 状态 Running · 重启策略 Always`）。
 */
const podRows = computed(() => {
  const obj = detail.value;
  if (!obj || target.value.resource !== 'pods') return [];
  const status = obj.status ?? {};
  return [
    { label: '所在节点', value: podNodeName.value || '-' },
    { label: '容器组IP', value: String(status.podIP ?? '-') },
    { label: '状态', value: String(status.phase ?? '-') },
    { label: '重启策略', value: String(obj.spec?.restartPolicy ?? '-') },
  ] as { label: string; value: string }[];
});

// ---------------------------------------------------------------------------
// 事件（原版底部「K8S事件 (N)」）
// ---------------------------------------------------------------------------

const events = ref<any[]>([]);
const eventsLoading = ref(false);

async function loadEvents() {
  const { clusterId } = target.value;
  if (!clusterId || !detail.value) return;
  eventsLoading.value = true;
  try {
    const res: any = await k8sGetPath(
      clusterId,
      eventsPath(target.value, detail.value),
    );
    events.value = res?.items ?? [];
    // 换对象 ⇒ 分页回到第一页（原版重新 mount 时 pageNum 归 1）。
    eventLoaded.value = EVENT_PAGE_SIZE;
  } catch {
    events.value = [];
  } finally {
    eventsLoading.value = false;
  }
}

// ---------------------------------------------------------------------------
// 运维动作（上游 cd.kuboard.cn + 调试容器）
// ---------------------------------------------------------------------------

/** 工作负载类型 ⇒ 可重启 / 可改镜像 tag（kind 取上游枚举值）。 */
const WORKLOAD_KINDS = new Set(['daemonsets', 'deployments', 'statefulsets']);

const workloadKind = computed(() => {
  const r = target.value.resource;
  return WORKLOAD_KINDS.has(r) ? r : '';
});

/** Pod ⇒ 可注入调试容器 / 容器文件。 */
const isPod = computed(() => target.value.resource === 'pods');
/** 节点（api/v1/nodes）。 */
const isNode = computed(() => target.value.resource === 'nodes');
/** DaemonSet / StatefulSet / Job / CronJob / Ingress（各自有原版专属块）。 */
const isDeployment = computed(() => target.value.resource === 'deployments');
const isDaemonSet = computed(() => target.value.resource === 'daemonsets');
const isStatefulSet = computed(() => target.value.resource === 'statefulsets');
const isJob = computed(() => target.value.resource === 'jobs');
const isCronJob = computed(() => target.value.resource === 'cronjobs');
const isIngress = computed(() => target.value.resource === 'ingresses');

// ---------------------------------------------------------------------------
// 节点详情：状态条 / 节点状态 / 标签与污点 / 资源与指标 / 容器组 CIDR & 内网 IP
// ---------------------------------------------------------------------------

/** 该节点上的容器组（汇总请求 / 限制用）。 */
const nodePods = ref<any[]>([]);
/** 该节点上的容器组数（cluster-cache/pod-count-on-nodes）。 */
const nodePodCount = ref<null | number>(null);
/** metrics-server 的节点用量（取不到为 null）。 */
const nodeUsage = ref<null | { cpuCores: number; memoryBytes: number }>(null);
/** 节点是否被封锁（spec.unschedulable）。 */
const nodeUnschedulable = ref(false);
const nodeBusy = ref(false);
/** 节点 Shell 对话框。 */
const nodeShellVisible = ref(false);
/** 节点「清空节点」对话框（原版：排空节点）。 */
const nodeDrainVisible = ref(false);

/** 封禁 / 解禁节点（PATCH spec.unschedulable）。 */
async function toggleCordon() {
  const { clusterId, name } = target.value;
  if (!clusterId || !name || nodeBusy.value) return;
  nodeBusy.value = true;
  const next = !nodeUnschedulable.value;
  try {
    await k8sPatchPath(clusterId, `/api/v1/nodes/${encodeURIComponent(name)}`, {
      spec: { unschedulable: next },
    });
    nodeUnschedulable.value = next;
    ElMessage.success(next ? '已封禁节点' : '已解禁节点');
    detail.value = await k8sGetPath(clusterId, objectPath.value);
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '操作失败');
  } finally {
    nodeBusy.value = false;
  }
}

/** 排空节点完成后：刷新节点对象与该节点上的容器组列表。 */
async function onNodeDrainDone() {
  const { clusterId } = target.value;
  if (!clusterId) return;
  nodeUnschedulable.value = true;
  try {
    detail.value = await k8sGetPath(clusterId, objectPath.value);
  } catch {
    /* 刷新失败保持原样 */
  }
  await loadNodeDetail().catch(() => {});
}

async function loadNodeDetail() {
  nodePods.value = [];
  nodePodCount.value = null;
  nodeUsage.value = null;
  if (!isNode.value) return;
  const { clusterId, name } = target.value;
  if (!clusterId || !name) return;
  const [podsRes, countsRes, metricsRes] = await Promise.all([
    k8sGetPath(
      clusterId,
      `/api/v1/pods?fieldSelector=${encodeURIComponent(`spec.nodeName=${name}`)}`,
    ).catch(() => null),
    getPodCountOnNodes({ clusterId }).catch(() => null),
    metricsServerNodes(clusterId).catch(() => null),
  ]);
  nodePods.value = podsRes?.items ?? [];
  nodeUnschedulable.value = detail.value?.spec?.unschedulable === true;
  const counts = Array.isArray(countsRes)
    ? countsRes
    : ((countsRes as any)?.data ?? []);
  const one = (counts as any[]).find?.((c) => c?.nodeName === name);
  nodePodCount.value = one ? Number(one.count ?? 0) : null;
  const items: any[] = (metricsRes as any)?.response?.items ?? [];
  const metric = items.find((m) => m?.metadata?.name === name);
  if (metric?.usage) {
    nodeUsage.value = {
      cpuCores: parseQuantity(metric.usage.cpu),
      memoryBytes: parseQuantity(metric.usage.memory),
    };
  }
}

// ---------------------------------------------------------------------------
// StatefulSet：controllerrevisions（版本视图卡）
// ---------------------------------------------------------------------------

const controllerRevisions = ref<any[]>([]);
const stsSelectedRevision = ref('');

async function loadControllerRevisions() {
  controllerRevisions.value = [];
  stsSelectedRevision.value = '';
  if (!isStatefulSet.value) return;
  const { clusterId, namespace } = target.value;
  if (!clusterId || !namespace) return;
  try {
    const res: any = await k8sGetPath(
      clusterId,
      `/apis/apps/v1/namespaces/${namespace}/controllerrevisions`,
    );
    const uid = String(detail.value?.metadata?.uid ?? '');
    controllerRevisions.value = (res?.items ?? []).filter(
      (rev: any) =>
        String(rev?.metadata?.ownerReferences?.[0]?.uid ?? '') === uid ||
        (uid === '' &&
          String(rev?.metadata?.ownerReferences?.[0]?.name ?? '') ===
            target.value.name),
    );
  } catch {
    controllerRevisions.value = [];
  }
}

/** Job 的容器组（labelSelector job-name=<name>）。 */
const jobPods = ref<any[]>([]);

async function loadJobPods() {
  jobPods.value = [];
  if (!isJob.value) return;
  const { clusterId, namespace, name } = target.value;
  if (!clusterId || !namespace) return;
  try {
    const res: any = await k8sGetPath(
      clusterId,
      `/api/v1/namespaces/${namespace}/pods?labelSelector=${encodeURIComponent(
        `job-name=${name}`,
      )}`,
    );
    jobPods.value = res?.items ?? [];
  } catch {
    jobPods.value = [];
  }
}

/**
 * 头部「更多」下拉的项数徽标（原版 43 实测 30895，2026-12-18）：
 *   Deployment 5 / StatefulSet 5 / DaemonSet 4 / CronJob 4；
 *   Job / Ingress / Node **没有**「更多」下拉（头部直接摆 官方文档 / API 参考）。
 */
const hasMoreMenu = computed(
  () => !isJob.value && !isIngress.value && !isNode.value,
);
const moreMenuCount = computed(() => {
  if (isDaemonSet.value || isCronJob.value) return 4;
  return 5;
});
/** 头部「API 参考」独立按钮（DS / Job / CronJob / Ingress / Node）。 */
const hasApiRefButton = computed(
  () =>
    isDaemonSet.value ||
    isJob.value ||
    isCronJob.value ||
    isIngress.value ||
    isNode.value,
);
/** 头部「官方文档」独立按钮（Job / Ingress / Node）。 */
const hasDocsButton = computed(
  () => isJob.value || isIngress.value || isNode.value,
);

/** 该工作负载的容器组（按 selector 匹配）。 */
const workloadOwnPods = computed<any[]>(() => {
  const sel = detail.value?.spec?.selector?.matchLabels ?? {};
  const keys = Object.keys(sel);
  const list: any[] = workloadPods.value ?? [];
  if (keys.length === 0) return [];
  return list.filter((p) =>
    keys.every((k) => p?.metadata?.labels?.[k] === sel[k]),
  );
});

/**
 * Service 详情页的 endpoints（原版 ServiceDetails / ServiceBackendsTable 用它
 * 算后端地址与命名端口解析）。取不到时保持 null，三块仍按 svc 渲染。
 */
const serviceEndpoints = ref<any>(null);

/** 拉 Service 同名的 endpoints（原版 GET /api/v1/namespaces/{ns}/endpoints/{name}）。 */
async function loadServiceEndpoints() {
  const { clusterId, name, namespace, resource } = target.value;
  if (!clusterId || !namespace || !name || resource !== 'services') {
    serviceEndpoints.value = null;
    return;
  }
  try {
    serviceEndpoints.value = await k8sGetPath(
      clusterId,
      `/api/v1/namespaces/${encodeURIComponent(namespace)}/endpoints/${encodeURIComponent(name)}`,
    );
  } catch {
    serviceEndpoints.value = null;
  }
}

/** Service ⇒ 可做端口代理（Pod 也可以，走 podIP）。 */
const isService = computed(() => target.value.resource === 'services');

/** 端口代理支持的对象类型（后端 proxy-discover 只认这两个）。 */
const proxyResource = computed(() => {
  if (isPod.value) return 'pods';
  if (isService.value) return 'services';
  return '';
});

/** Pod 里的容器名（文件上传/下载要能选容器）。 */
const containerNames = computed<string[]>(() =>
  containers.value.map((c) => c.name).filter(Boolean),
);

/**
 * 单个容器的「日志」入口（容器行右侧）。
 *
 * 上游口径（v4.3.7.1 `ContainerDetails-*.js` 的 Q()）：容器详情里的「日志」
 * 一律跳 `/k8s/{cid}/api/v1/namespaces/{ns}/pods/{pod}/log?container={name}`，
 * 也就是**容器由调用方带 query 指定**——原版日志页本身没有容器下拉。
 * 因此多容器 Pod 在这里点哪个容器，日志页就只看哪个容器。
 */
function openContainerLogs(row: any) {
  const container = String(row?.name ?? '');
  const t = target.value;
  if (!container || !isPod.value || !t.name) return;
  void router
    .push({
      path: `/k8s/${encodeURIComponent(t.clusterId)}/api/v1/namespaces/${encodeURIComponent(
        t.namespace,
      )}/pods/${encodeURIComponent(t.name)}/log`,
      query: { container },
    })
    .catch(() => undefined);
}

// ---------------------------------------------------------------------------
// 动作：回滚 / 删除副本集 / 删除容器组 / 容器终端 / 事件档位
// ---------------------------------------------------------------------------

/**
 * 回滚到某个发布版本。
 *
 * 原版口径（ReplicaSetsItem 的 ht()）：
 *   · 确认后 PUT 整个 workload（body 是「workload + 副本集模板」的合并体）；
 *   · 成功提示「已回滚到 #N」（原版 i18n undo / rollbackDone）。
 */
async function onRollback(payload: { body: any; revision: number }) {
  const { clusterId, namespace, resource } = target.value;
  if (!clusterId || !namespace) return;
  // 原版有二次确认（ReplicaSetsItem 的 ht()：confirmRollbackMsg）。
  try {
    await ElMessageBox.confirm(
      `确定要回滚到 #${payload.revision} 吗？`,
      '回滚确认',
      { cancelButtonText: '取消', confirmButtonText: '确定', type: 'warning' },
    );
  } catch {
    return;
  }
  const apiGroup = target.value.apiGroup;
  const base = apiGroup ? `/apis/${apiGroup}/v1` : '/api/v1';
  rollingBack.value = true;
  try {
    await k8sPutPath(
      clusterId,
      `${base}/namespaces/${namespace}/${resource}/${encodeURIComponent(
        target.value.name,
      )}`,
      payload.body,
    );
    ElMessage.success(`已回滚到 #${payload.revision}`);
    await load();
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '回滚失败');
  } finally {
    rollingBack.value = false;
  }
}

/** 删除某个版本的副本集（原版 removeReplicaSet：DELETE apps/v1 replicasets/<name>）。 */
async function onRemoveReplicaSet(payload: { name: string }) {
  const { clusterId, namespace } = target.value;
  if (!clusterId || !namespace) return;
  try {
    await k8sDeletePath(
      clusterId,
      `/apis/apps/v1/namespaces/${namespace}/replicasets/${encodeURIComponent(
        payload.name,
      )}`,
    );
    ElMessage.success('副本集已删除');
    await Promise.all([loadReplicaSets(), loadWorkloadPods()]);
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '删除副本集失败');
  }
}

/** 删除容器组（原版 DeletePodsInRs）。 */
async function onRemovePod(payload: { name: string; namespace: string }) {
  const { clusterId } = target.value;
  if (!clusterId) return;
  try {
    await k8sDeletePath(
      clusterId,
      `/api/v1/namespaces/${payload.namespace}/pods/${encodeURIComponent(
        payload.name,
      )}`,
    );
    ElMessage.success('容器组已删除');
    await Promise.all([loadWorkloadPods(), loadJobPods()]);
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '删除容器组失败');
  }
}

/** 查看副本集 YAML（弹窗展示）。 */
const replicaSetYamlVisible = ref(false);
const replicaSetYaml = ref('');

function onViewReplicaSetYaml(payload: { replicaSet: any }) {
  replicaSetYaml.value = objectYaml(payload.replicaSet);
  replicaSetYamlVisible.value = true;
}

/** pods-root 容器组卡的「YAML」。 */
function onViewPodYaml(payload: { pod: any }) {
  replicaSetYaml.value = objectYaml(payload.pod);
  replicaSetYamlVisible.value = true;
}

/** 终端可选的 shell（原版下拉逐字：bash / sh / cmd / powershell）。 */

/**
 * 容器级终端。
 *
 * 原版口径（ContainerDetails 的 K(shell)）：跳终端页并带上容器名与 shell，
 * 终端页再用 pods/exec 进容器。原版的下拉提供 bash / sh / cmd / powershell。
 */
function openContainerTerminal(row: any, shell = 'bash') {
  const container = String(row?.name ?? '');
  const t = target.value;
  if (!container || !isPod.value || !t.name) return;
  void router
    .push({
      path: `/k8s/${encodeURIComponent(t.clusterId)}/api/v1/namespaces/${encodeURIComponent(
        t.namespace,
      )}/pods/${encodeURIComponent(t.name)}/exec`,
      query: { container, shell },
    })
    .catch(() => undefined);
}

/** 事件区档位：全部事件 / 仅看告警（原版 show-filter 的两档）。 */
const eventFilter = ref<'all' | 'warning'>('all');

/**
 * 事件分页（原版 EventsRegardingObject 的 pageSize=10 ＋「查看更多」）。
 *
 * 原版是**服务端**分页（listK8sObjectInCache 带 pageNum / pageSize，
 * orderBy=creationTimestamp），本仓一次性取回全部事件 ⇒ 在前端按同样的
 * 页大小切片，「已显示 N 条，共 M 条」与「查看更多」的判定口径与原版一致。
 */
const EVENT_PAGE_SIZE = 10;

/** 已加载的原始事件条数（原版 = pageNum * pageSize）。 */
const eventLoaded = ref(EVENT_PAGE_SIZE);

/** 事件总数（原版「已显示 N 条，共 M 条」的 M = 服务端 total）。 */
const eventTotal = computed(() => eventRows(events.value).length);

/** 当前已加载页内的事件（先切片，再按档位过滤，与原版一致）。 */
const eventList = computed(() => {
  const rows = eventRows(events.value).slice(0, eventLoaded.value);
  if (eventFilter.value === 'all') return rows;
  return rows.filter((r: any) => r.type === 'Warning');
});

/** 还有更多事件可加载（原版 total > events.length 时显示「查看更多」）。 */
const eventHasMore = computed(() => eventLoaded.value < eventTotal.value);

/**
 * 空态文案（原版 EventsRegardingObject 的两条 i18n 逐字）。
 *
 *   · 无事件：「没有与 <对象名> 关联的事件」；
 *   · 「仅看告警」档下无告警：「没有告警事件」。
 */
const eventEmptyText = computed(() =>
  eventFilter.value === 'warning'
    ? '没有告警事件'
    : `没有与 ${target.value.name} 关联的事件`,
);

/**
 * 滚动到同页的事件区（发布进度条的「查看事件」）。
 *
 * 原版 WorkloadStatusStrip 只 emit `view-events`，而在已取证的 chunk
 * （index.js / Pods / ReplicaSets / PodsItem）里**找不到监听方** ⇒ 原版点按
 * 实际无效果。本仓把它接成「滚到同页事件区」，属于展示增强，已记入差距报告。
 */
function scrollToEvents() {
  if (typeof document === 'undefined') return;
  const el = document.querySelector('.events');
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/** 「查看更多」：再加载一页。 */
function loadMoreEvents() {
  eventLoaded.value = Math.min(
    eventTotal.value,
    eventLoaded.value + EVENT_PAGE_SIZE,
  );
}

/**
 * 切到「仅看告警」且当前页没有告警时自动再翻一页（原版 u()）。
 *
 * 原版逐字：warningOnly 且过滤后为空、但还有未加载的事件 ⇒ 继续加载。
 */
function onEventFilterChange() {
  if (
    eventFilter.value === 'warning' &&
    eventList.value.length === 0 &&
    eventHasMore.value
  ) {
    loadMoreEvents();
  }
}

/** 编辑 ⇒ 跳编辑页（复刻既有 /edit 路由，与列表页「编辑」同一条路）。 */
function onEdit() {
  const t = target.value;
  if (!t.clusterId || !t.resource || !t.name) return;
  void router
    .push(
      `/k8s/${encodeURIComponent(t.clusterId)}/${t.apiGroup || 'api'}/${t.version}` +
        `${t.namespace ? `/namespaces/${encodeURIComponent(t.namespace)}` : ''}` +
        `/${t.resource}/${encodeURIComponent(t.name)}/edit`,
    )
    .catch(() => undefined);
}

/**
 * YAML 弹窗（原版头部的独立 YAML 按钮）。
 *
 * 原版口径（K8sPageFormView 的 `re()`）：打开 **可编辑** 的 YAML 对话框，
 * 保存时 PUT 回 apiserver。本仓同构：编辑 → 解析 YAML → PUT。
 */
const yamlDialogVisible = ref(false);

/** YAML 保存中。 */
const yamlSaving = ref(false);

function onOpenYaml() {
  yamlDialogVisible.value = true;
}

/** 保存 YAML（解析失败不写回）。 */
async function onSaveYaml(text: string) {
  const body = parseYamlObject(text);
  if (!body) {
    ElMessage.error('YAML 解析失败');
    return;
  }
  yamlSaving.value = true;
  try {
    await k8sPutPath(target.value.clusterId, objectPath.value, body);
    ElMessage.success('已保存');
    yamlDialogVisible.value = false;
    await load();
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '保存失败');
  } finally {
    yamlSaving.value = false;
  }
}

/**
 * 创建副本（原版「创建副本」）。
 *
 * 原版口径：复制当前对象，新名 = 原名 + '-copy'，并清掉不该复制的字段
 *（uid / resourceVersion / creationTimestamp / 管理字段）。
 */
async function onCreateCopy() {
  const t = target.value;
  if (!t.clusterId || !t.resource || !t.name || !detail.value) return;
  // ⚠️ 用 JSON 往返做深拷贝：detail.value 是 Vue 响应式代理，
  // structuredClone 对 Proxy 会抛 DataCloneError。
  // eslint-disable-next-line unicorn/prefer-structured-clone -- 响应式 Proxy 不能 structuredClone
  const body = JSON.parse(JSON.stringify(detail.value));
  body.metadata = body.metadata ?? {};
  body.metadata.name = `${t.name}-copy`;
  delete body.metadata.uid;
  delete body.metadata.resourceVersion;
  delete body.metadata.generation;
  delete body.metadata.creationTimestamp;
  delete body.metadata.selfLink;
  delete body.metadata.managedFields;
  delete body.metadata.ownerReferences;
  delete body.metadata.finalizers;
  const apiGroup = t.apiGroup;
  const base = apiGroup ? `/apis/${apiGroup}/v1` : '/api/v1';
  const ns = t.namespace
    ? `/namespaces/${encodeURIComponent(t.namespace)}`
    : '';
  try {
    await k8sPostPath(t.clusterId, `${base}${ns}/${t.resource}`, body);
    ElMessage.success('副本已创建');
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '创建副本失败');
  }
}

/**
 * 「更多」菜单（原版 dropdown 的 6 项）。
 *
 * 原版实测（43，Deployment 详情，2026-12-09）：
 *   官方文档 / API 参考 / 删除 / 返回列表 / 展开或收起元信息 / 分享。
 */
function onMoreCommand(command: string) {
  switch (command) {
    case 'apiRef': {
      window.open(
        'https://kubernetes.io/docs/reference/generated/kubernetes-api/',
        '_blank',
      );
      break;
    }
    case 'back': {
      if (listPath.value) {
        void router.push({ path: listPath.value });
      }
      break;
    }
    case 'delete': {
      deleteVisible.value = true;
      break;
    }
    case 'docs': {
      window.open('https://kuboard.cn/docs', '_blank');
      break;
    }
    case 'meta': {
      metaCollapsed.value = !metaCollapsed.value;
      break;
    }
    case 'share': {
      // 原版「分享」= 复制当前页面链接（不跳转）。此前误写成「先跳列表再提示已复制」。
      void copyPageLink();
      break;
    }
    default: {
      break;
    }
  }
}

/** 「更多细节」块是否收起（原版「展开或收起元信息」）。 */
const metaCollapsed = ref(false);

/**
 * 复制当前页面链接（原版「分享」）。
 *
 * 剪贴板 API 在非安全上下文（http + 非 localhost）不可用 ⇒ 失败时明确提示，
 * 不要谎报「已复制」。
 */
async function copyPageLink() {
  const url = typeof window === 'undefined' ? '' : window.location.href;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    ElMessage.success('已复制当前页面链接');
  } catch {
    ElMessage.warning('浏览器不允许自动复制，请手动复制地址栏');
  }
}

/**
 * 容器级文件浏览器（原版 ContainerFileBrowser）。
 *
 * 原版口径：每个容器一个「文件浏览器」入口，弹窗内做上传/下载/编辑。
 * 本仓复刻已有容器文件对话框（PodFilesDialog，按容器列表选），
 * 这里把选中容器带进去即可。
 */
const filesContainer = ref('');

function openContainerFiles(row: any) {
  filesContainer.value = String(row?.name ?? '');
  filesVisible.value = true;
}

/** CI/CD 集成面板（弹窗）。 */
const cicdVisible = ref(false);

/**
 * CI/CD 脚本内容。
 *
 * 原版 CICD 面板给出的是**可直接执行的 curl 脚本**（改镜像 tag / 重启工作负载），
 * 需要先选 AccessKey。本仓给同源脚本：把对象路径与动作写清楚，
 * 集群地址取当前实例的 origin。
 */
const cicdScripts = computed(() => {
  const t = target.value;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const apiGroup = t.apiGroup ? `/apis/${t.apiGroup}/v1` : '/api/v1';
  const ns = t.namespace ? `/namespaces/${t.namespace}` : '';
  const base = `${origin}/k8s-api/${t.clusterId}${apiGroup}${ns}/${t.resource}`;
  return {
    image: [
      '# 1) 取当前工作负载的镜像 tag',
      `curl -s '${base}/${t.name}' | jq -r '.spec.template.spec.containers[].image'`,
      '',
      '# 2) 改镜像 tag 后整体 PUT 回 apiserver（同原版 K8sMethodEnum.put）',
      "curl -s -X PUT -H 'Content-Type: application/json' \\",
      `  --data @deployment.json '${base}/${t.name}'`,
    ].join('\n'),
    restart: [
      '# 重启工作负载：删掉当前副本集，让 Deployment 按模板重建',
      `curl -s -X DELETE '${base}/replicasets/<replicaSetName>'`,
    ].join('\n'),
  };
});

/** 复制 CI/CD 脚本到剪贴板。 */
async function copyCicdScript(kind: 'image' | 'restart') {
  const text = cicdScripts.value[kind];
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success('已复制');
  } catch {
    ElMessage.warning('浏览器不允许自动复制，请手动选中脚本复制');
  }
}

/**
 * 追踪日志：跳日志页并带上容器名（原版 tailLogs 入口）。
 *
 * 原版口径（ContainerDetails 的 Q()）：跳 /log?container=<name>，
 * 日志页默认就是跟随模式。
 */
function openContainerTailLogs(row: any) {
  const container = String(row?.name ?? '');
  const t = target.value;
  if (!container || !isPod.value || !t.name) return;
  void router
    .push({
      path: `/k8s/${encodeURIComponent(t.clusterId)}/api/v1/namespaces/${encodeURIComponent(
        t.namespace,
      )}/pods/${encodeURIComponent(t.name)}/log`,
      query: { container },
    })
    .catch(() => undefined);
}

/**
 * 下载日志：原版是弹窗（可设时长与百分比），本仓用**同源下载**直取日志文件。
 *
 * ⚠️ 与原版的差异：原版走 apiserver 的 log 接口并按时间窗聚合；
 * 本仓取当前容器的日志流直接存文件（内容等价，聚合窗口不可选）。
 */
async function openContainerDownloadLogs(row: any) {
  const container = String(row?.name ?? '');
  const t = target.value;
  if (!container || !isPod.value || !t.name) return;
  try {
    const res: any = await k8sGetPath(
      t.clusterId,
      `/api/v1/namespaces/${encodeURIComponent(t.namespace)}/pods/${encodeURIComponent(
        t.name,
      )}/log?container=${encodeURIComponent(container)}&tailLines=2000`,
    );
    const text = typeof res === 'string' ? res : JSON.stringify(res ?? '');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t.namespace}_${t.name}_${container}.log`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '下载日志失败');
  }
}

/**
 * 「批量执行」（原版容器块的批量执行按钮）。
 *
 * 原版口径（ContainerDetails 的 W()）：先用 resolvePods 解析**同一工作负载**
 * 的全部容器组（controller → selector → 列容器组），再打开批量执行弹窗。
 */
const batchExecVisible = ref(false);

/** 批量执行的目标容器组（原始 apiserver 响应）。 */
const batchExecPods = ref<any[]>([]);

/** 批量执行的容器名。 */
const batchExecContainer = ref('');

/** 批量执行的工作负载名。 */
const batchExecWorkload = ref('');

/** 打开批量执行弹窗（先解析目标容器组）。 */
async function openBatchExec(row: any) {
  const t = target.value;
  const container = String(row?.name ?? '');
  if (!t.clusterId || !t.namespace || !t.name || !container) return;
  try {
    const scope = await resolveBatchScope(
      t.clusterId,
      t.namespace,
      t.name,
      container,
    );
    batchExecPods.value = scope.pods;
    batchExecContainer.value = scope.containerName || container;
    batchExecWorkload.value = scope.workloadName;
    batchExecVisible.value = true;
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '解析批量执行目标失败');
  }
}

const restartVisible = ref(false);
const imageTagVisible = ref(false);
const debugVisible = ref(false);
/** 从 pods-root 容器组卡点「调试容器」时的目标容器组（空 = 当前页对象）。 */
const debugTarget = ref<{ name: string; namespace: string }>({
  name: '',
  namespace: '',
});

/** pods-root 容器组卡的「调试容器」。 */
function openDebugForPod(payload: { pod: any }) {
  debugTarget.value = {
    name: String(payload?.pod?.metadata?.name ?? target.value.name),
    namespace: String(
      payload?.pod?.metadata?.namespace ?? target.value.namespace,
    ),
  };
  debugVisible.value = true;
}
/** 容器文件（下载/上传）。 */
const filesVisible = ref(false);
/** 端口代理。 */
const proxyVisible = ref(false);
/** 端口代理的预选端口（端口行「代理」按钮带入，原版按该端口直达）。 */
const proxyPort = ref<number | undefined>(undefined);

/** 端口行的「代理」（带上该行的服务端口，原版 ServiceDetails 行为）。 */
function openServiceProxy(port: number) {
  proxyPort.value = port;
  proxyVisible.value = true;
}
/** 变更历史（上游 K8sHistory：按月加载审计修订记录）。 */
/** 删除对象（原版 HandleDeleteDialog）。 */
const deleteVisible = ref(false);

/**
 * 删除成功后回列表页（原版 oe() 回列表并带 autoRefresh=true）。
 *
 * 成功提示由弹窗自己发（实测弹了两次：弹窗 + 这里），所以这里不再提示。
 */
function onDeleted() {
  if (!listPath.value) return;
  router.push({ path: listPath.value, query: { autoRefresh: 'true' } });
}

onMounted(load);

// 同一个路由复用（同名对象之间跳转）时重新取数。
/**
 * 顶栏上下文条（原版 tool-bar-lf__context）：
 *   「集群名称 <cluster> / 名称空间 <ns> / <Kind>详情 <name>」＋ 页签按钮组。
 * 43 双侧实测（30895）：这排东西在**顶栏**，正文里没有。
 */
watch(
  [
    () => detailTabs.value.map((t) => t.name).join(','),
    () => tab.value,
    () => clusterName.value,
    () => target.value.namespace,
    () => target.value.name,
    () => resourceLabel.value,
  ],
  () => {
    if (!detail.value) return;
    const crumb = [
      { key: '集群名称', value: clusterName.value || target.value.clusterId },
    ];
    if (target.value.namespace) {
      crumb.push({ key: '名称空间', value: target.value.namespace });
    }
    crumb.push({
      key: `${resourceLabel.value}详情`,
      value: target.value.name,
    });
    showDetailTabs({
      active: tab.value,
      crumb,
      switchTab: (name: string) => switchTab(name),
      tabs: detailTabs.value,
    });
  },
  { immediate: true },
);

onUnmounted(() => {
  hideDetailTabs();
});

watch(
  () => [target.value.clusterId, target.value.namespace, target.value.name],
  (next, prev) => {
    if (!prev) return;
    if (next.join('/') === prev.join('/')) return;
    derivedPods.value = [];
    load();
  },
);
</script>

<template>
  <div v-loading="loading" class="resource-detail">
    <el-alert
      v-if="error"
      class="mb-4"
      :closable="false"
      :title="error"
      type="error"
    />

    <!-- 错误信息（原版错误页形态：对象不存在时仍给出可排查的请求上下文） -->
    <el-card v-if="errorInfo" class="error-detail mb-4" shadow="never">
      <h3 class="error-detail__title">错误信息</h3>
      <el-descriptions :column="1" border size="small">
        <el-descriptions-item label="请求 Method">
          {{ errorInfo.method }}
        </el-descriptions-item>
        <el-descriptions-item label="请求 URL">
          <span class="text-mono">{{ errorInfo.url }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="响应状态">
          {{ errorInfo.status }}
        </el-descriptions-item>
        <el-descriptions-item label="响应时间">
          {{ errorInfo.time }}
        </el-descriptions-item>
        <el-descriptions-item label="错误消息">
          {{ errorInfo.message }}
        </el-descriptions-item>
        <el-descriptions-item label="错误描述">
          <pre class="error-detail__pre">{{ errorInfo.description }}</pre>
        </el-descriptions-item>
        <el-descriptions-item label="TRACE ID">
          <span class="text-mono">{{ errorInfo.traceId }}</span>
        </el-descriptions-item>
      </el-descriptions>
      <div class="error-detail__hint">你所访问的资源不存在！</div>
    </el-card>

    <template v-if="detail">
      <!-- 面包屑：原版是「<Kind> / <Kind> Details」 -->
      <el-breadcrumb class="crumbs" separator="/">
        <el-breadcrumb-item :to="listPath ? { path: listPath } : undefined">
          {{ resourceLabel }}
        </el-breadcrumb-item>
        <el-breadcrumb-item>{{ resourceLabel }}详情</el-breadcrumb-item>
      </el-breadcrumb>

      <div class="head">
        <div class="head__main">
          <h2 class="head__name">{{ target.name }}</h2>
          <!-- 副本数步进器（原版头部 `2 / 2 ▲▼`；仅 Deployment / StatefulSet） -->
          <span
            v-if="canScale"
            class="head__scale"
            data-testid="replica-stepper"
            :title="`就绪 ${scaleReady} / 期望 ${scaleDesired}`"
          >
            <span class="head__scale-num"
              >{{ scaleReady }} / {{ scaleDesired }}</span
            >
            <el-button
              class="head__scale-btn"
              :disabled="scaling"
              size="small"
              text
              data-testid="replica-step-up"
              @click="scaleTo(scaleDesired + 1)"
            >
              ▲
            </el-button>
            <el-button
              class="head__scale-btn"
              :disabled="scaling || scaleDesired <= 0"
              size="small"
              text
              data-testid="replica-step-down"
              @click="scaleTo(scaleDesired - 1)"
            >
              ▼
            </el-button>
          </span>
          <div class="head__tags">
            <el-tag type="info">
              集群 {{ clusterName || target.clusterId }}
            </el-tag>
            <el-tag v-if="target.namespace" type="info">
              名称空间 {{ target.namespace }}
            </el-tag>
            <span v-if="primaryOwnerRoute" class="head__owner">
              <el-link
                type="primary"
                :href="primaryOwnerRoute"
                @click.prevent="router.push(primaryOwnerRoute)"
              >
                {{ primaryOwnerText }}
              </el-link>
            </span>
          </div>
        </div>
        <div class="head__actions">
          <!--
            头部动作区（原版 K8sPageFormView 的 actions 插槽）。
            原版实测（43，Deployment 详情，2026-12-08）：
            编辑 / 调整镜像版本 / 重启 / CI/CD 集成 / YAML / 创建副本 / 更多(6) / 删除。
            本仓保留可等价实现的：编辑、调整镜像版本（=修改镜像 tag）、
            重启（=重启工作负载）、CI/CD 集成、创建副本、删除。
          -->
          <!--
            节点页头（原版 30895，2026-12-18）：`封禁 / 清空节点 / Shell / YAML / 官方文档 / API 参考`
            —— 没有「编辑 / 创建副本 / 删除」。
          -->
          <template v-if="isNode">
            <el-button
              type="primary"
              :disabled="nodeBusy"
              @click="toggleCordon"
            >
              {{ nodeUnschedulable ? '解禁' : '封禁' }}
            </el-button>
            <el-button @click="nodeDrainVisible = true">清空节点</el-button>
            <el-button @click="nodeShellVisible = true">Shell</el-button>
            <el-button type="info" plain @click="onOpenYaml">YAML</el-button>
          </template>
          <el-button
            v-else-if="workloadKind || target.resource"
            type="primary"
            plain
            @click="onEdit"
          >
            编辑
          </el-button>
          <el-button
            v-if="workloadKind"
            type="primary"
            plain
            @click="imageTagVisible = true"
          >
            调整镜像版本
          </el-button>
          <el-button
            v-if="workloadKind"
            type="primary"
            plain
            @click="restartVisible = true"
          >
            重启
          </el-button>
          <el-button
            v-if="workloadKind"
            type="primary"
            plain
            @click="cicdVisible = true"
          >
            CI/CD 集成
          </el-button>
          <!--
            YAML（原版头部的独立 YAML 按钮：打开可编辑的 YAML 对话框）。
            原版顺序：编辑 / 调整镜像版本 / 重启 / CI/CD 集成 / YAML / 创建副本。
          -->
          <el-button
            v-if="target.resource && !isNode"
            type="info"
            plain
            @click="onOpenYaml"
          >
            YAML
          </el-button>
          <el-button
            v-if="target.resource && !isNode"
            type="primary"
            plain
            @click="onCreateCopy"
          >
            创建副本
          </el-button>
          <!--
            原版 30895 实测（2026-12-18）：Job / Ingress / Node 的头部**没有**
            「更多」下拉，而是把「官方文档」「API 参考」直接摆在 YAML / 创建副本 之后；
            DaemonSet 与 CronJob 的「更多」徽标是 4（不是 5）。
          -->
          <el-button v-if="hasDocsButton" plain @click="onMoreCommand('docs')">
            官方文档
          </el-button>
          <el-button
            v-if="hasApiRefButton && (!hasMoreMenu || isDaemonSet || isCronJob)"
            plain
            @click="onMoreCommand('apiRef')"
          >
            API 参考
          </el-button>
          <el-dropdown
            v-if="hasMoreMenu"
            trigger="click"
            @command="onMoreCommand"
          >
            <el-button type="primary" plain>
              更多
              <span class="more__count" data-testid="more-count">{{
                moreMenuCount
              }}</span>
            </el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="docs">官方文档</el-dropdown-item>
                <el-dropdown-item v-if="moreMenuCount >= 5" command="apiRef">
                  API 参考
                </el-dropdown-item>
                <el-dropdown-item command="back">返回列表</el-dropdown-item>
                <el-dropdown-item command="meta">
                  展开或收起元信息
                </el-dropdown-item>
                <el-dropdown-item v-if="moreMenuCount >= 5" command="share">
                  分享
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <el-button
            v-if="!isNode"
            data-testid="btn-delete-object"
            type="danger"
            plain
            @click="deleteVisible = true"
          >
            删除
          </el-button>
        </div>
      </div>

      <!-- 详情 -->
      <template v-if="tab === 'detail'">
        <!--
          发布进度条（原版 WorkloadStatusStrip）。
          原版只对工作负载渲染，且放在**详情页签内的最上方**。
        -->
        <WorkloadStatusStrip
          v-if="isWorkload"
          :data="detail"
          @view-events="scrollToEvents"
        />

        <!--
          节点头部状态条（原版 `card kb-page__header` 里的 node-status-strip）：
          「已就绪 可调度 操作系统镜像 … 操作系统内核 … 容器引擎 … 体系结构 arm64」。
        -->
        <NodeDetailBlocks
          v-if="isNode && detail"
          only="strip"
          :node="detail"
          :pod-count="nodePodCount"
          :pods="nodePods"
          :usage="nodeUsage"
        />

        <el-descriptions v-if="!metaCollapsed" :column="2" border>
          <el-descriptions-item
            v-for="row in rows"
            :key="row.label"
            :label="row.label"
          >
            <pre class="raw">{{ row.value }}</pre>
          </el-descriptions-item>
        </el-descriptions>

        <el-descriptions
          v-if="!metaCollapsed && podRows.length > 0"
          class="mt-3"
          :column="2"
          border
        >
          <el-descriptions-item
            v-for="row in podRows"
            :key="row.label"
            :label="row.label"
          >
            <pre class="raw">{{ row.value }}</pre>
          </el-descriptions-item>
        </el-descriptions>

        <!--
          更多细节（原版 K8sMetadata 的折叠块，**默认收起**）。

          原版口径：折叠态只有一个「更多细节」按钮；展开后是
          UID / resourceVersion / generation ＋ 标签块 ＋ 注解块
          （标签与注解默认各显示前 3 条，超过给「展开全部 N 项」）。
        -->
        <div v-if="!metaCollapsed" class="meta-tech">
          <el-button
            text
            type="primary"
            size="small"
            @click="techExpanded = !techExpanded"
          >
            {{ techExpanded ? '收起' : '更多细节' }}
          </el-button>

          <template v-if="techExpanded">
            <el-descriptions class="mt-3" :column="2" border>
              <el-descriptions-item
                v-for="row in techRows"
                :key="row.label"
                :label="row.label"
              >
                <pre class="raw">{{ row.value }}</pre>
              </el-descriptions-item>
            </el-descriptions>

            <div class="meta-kv">
              <div class="meta-kv__label">
                标签 <span class="text-mono">{{ labelEntries.length }}</span>
              </div>
              <div v-if="shownLabels.length === 0" class="meta-kv__empty">
                无
              </div>
              <div v-else class="meta-kv__list">
                <div
                  v-for="kv in shownLabels"
                  :key="kv.key"
                  class="meta-kv__item"
                >
                  <span class="meta-kv__key">{{ kv.key }}</span>
                  <span class="meta-kv__val text-mono">{{ kv.value }}</span>
                </div>
                <el-button
                  v-if="labelEntries.length > 3"
                  text
                  type="primary"
                  size="small"
                  @click="showAllLabels = !showAllLabels"
                >
                  {{
                    showAllLabels
                      ? '收起'
                      : `展开全部 ${labelEntries.length} 项`
                  }}
                </el-button>
              </div>
            </div>

            <div class="meta-kv">
              <div class="meta-kv__label">
                注解
                <span class="text-mono">{{ annotationEntries.length }}</span>
              </div>
              <div v-if="shownAnnotations.length === 0" class="meta-kv__empty">
                无
              </div>
              <div v-else class="meta-kv__list">
                <div
                  v-for="kv in shownAnnotations"
                  :key="kv.key"
                  class="meta-kv__item"
                >
                  <span class="meta-kv__key">{{ kv.key }}</span>
                  <el-tooltip
                    :content="kv.value"
                    placement="top"
                    :show-after="200"
                    :disabled="kv.value.length < 40"
                  >
                    <span class="meta-kv__val meta-kv__val--wrap text-mono">
                      {{ kv.value }}
                    </span>
                  </el-tooltip>
                </div>
                <el-button
                  v-if="annotationEntries.length > 3"
                  text
                  type="primary"
                  size="small"
                  @click="showAllAnnotations = !showAllAnnotations"
                >
                  {{
                    showAllAnnotations
                      ? '收起'
                      : `展开全部 ${annotationEntries.length} 项`
                  }}
                </el-button>
              </div>
            </div>

            <!-- finalizers（原版 K8sMetadata 尾部的标签组） -->
            <div v-if="finalizers.length > 0" class="meta-kv">
              <div class="meta-kv__label">Finalizers</div>
              <div class="meta-kv__list meta-kv__list--row">
                <el-tag
                  v-for="one in finalizers"
                  :key="one"
                  size="small"
                  class="text-mono"
                >
                  {{ one }}
                </el-tag>
              </div>
            </div>
          </template>
        </div>

        <!--
          关联事件：原版把这块放在**头部身份块下方**（不是页面底部的页签），
          四列表头依次是「原因 / 时间 / 次数 / 信息」，无事件时的文案是
          「没有与 <对象名> 关联的事件」（prod-home 实测 2026-12-05）。
          页面底部那对「K8S事件 (N) / 待办 (M)」属于**全局通知浮层**
          （本仓已有 components/KubuddyNotice.vue），不是本页的页签。
        -->
        <!--
          节点「节点状态」卡（原版：6 个条件标签 + 异常详情 + 全部条件 (6)）。
        -->
        <NodeDetailBlocks
          v-if="isNode && detail"
          only="status"
          :node="detail"
          :pod-count="nodePodCount"
          :pods="nodePods"
          :usage="nodeUsage"
        />

        <!--
          原版 30895 实测：ConfigMap / Secret 详情**没有**事件区（body 里没有
          「原因 时间 次数 信息」/「没有与 … 关联的事件」），只有元信息 + 条目区。
        -->
        <section
          v-if="
            !['configmaps', 'ingresses', 'secrets'].includes(target.resource)
          "
          class="block events"
        >
          <div class="block__head">
            <!--
              事件区档位（原版 KbPageEventList 的 show-filter 两档）：
              「全部事件 / 仅看告警」＋「已显示 N 条，共 M 条」计数。
            -->
            <!--
              原版 EventsRegardingObject 逐字：`showFilter && events.length > 0` 才渲染
              档位与计数 ⇒ 无事件时整块工具条不出现，只留空态文案。
            -->
            <div v-if="eventTotal > 0" class="block__tools">
              <el-radio-group
                v-model="eventFilter"
                size="small"
                @change="onEventFilterChange"
              >
                <el-radio-button value="all">全部事件</el-radio-button>
                <el-radio-button value="warning">仅看告警</el-radio-button>
              </el-radio-group>
              <span class="block__count">
                已显示 {{ eventList.length }} 条，共 {{ eventTotal }} 条
              </span>
            </div>
          </div>
          <el-table
            v-loading="eventsLoading"
            :data="eventList"
            border
            size="small"
          >
            <el-table-column label="原因" prop="reason" width="200">
              <template #default="{ row }">
                <el-tag
                  :type="row.type === 'Warning' ? 'warning' : 'success'"
                  size="small"
                >
                  {{ row.reason }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="时间" width="220">
              <template #default="{ row }">
                {{ formatRelativeTime(row.lastSeen) || '-' }}
              </template>
            </el-table-column>
            <el-table-column label="次数" prop="count" width="80" />
            <el-table-column
              label="信息"
              prop="message"
              show-overflow-tooltip
            />
            <!--
              空态文案按档位切换（原版 noevents / noWarning 两条）。
            -->
            <template #empty>
              <el-empty :description="eventEmptyText" :image-size="60" />
            </template>
          </el-table>

          <!-- 「查看更多」（原版 pageSize=10 的翻页按钮） -->
          <div v-if="eventHasMore && eventTotal > 0" class="block__more">
            <el-button type="primary" size="small" @click="loadMoreEvents">
              查看更多
            </el-button>
          </div>
        </section>

        <!-- 节点「标签与污点 / 资源与指标 / 容器组 CIDR & 内网 IP」三张卡（原版在事件区之后）。 -->
        <NodeDetailBlocks
          v-if="isNode && detail"
          only="rest"
          :node="detail"
          :pod-count="nodePodCount"
          :pods="nodePods"
          :usage="nodeUsage"
        />

        <!-- Ingress 的两张卡（基本信息 / 详细信息：路由规则 + TLS + 默认后端 + 状态）。 -->
        <IngressDetailBlocks v-if="isIngress && detail" :ingress="detail" />

        <!--
          ConfigMap / Secret 的条目区（原版「条目模式」：`KEY = value`，Secret 解码明文）。
          43 实测 30895：ConfigMap `alert-platform-env` / Secret `alert-pg` 详情正文
          各有一张这样的卡；复刻此前完全没有渲染，正文只剩元信息与事件。
        -->
        <ConfigDataBlock
          v-if="
            detail &&
            (target.resource === 'configmaps' || target.resource === 'secrets')
          "
          :object="detail"
          :resource="target.resource"
        />

        <!--
          Service 详情页的三块（原版 ServiceOverviewCard / ServiceDetails /
          ServiceBackendsTable）：服务概览卡 → 端口表 → 后端地址。
          原版顺序实测（43，30895）：元信息 → 事件 → 概览 → 端口 → 后端地址。
        -->
        <ServiceDetailBlocks
          v-if="isService && detail"
          :cluster-id="target.clusterId"
          :endpoints="serviceEndpoints"
          :svc="detail"
          @proxy="openServiceProxy"
        />

        <!--
          Pod 的「容器」区（原版 kb-view-container-details 卡片式，无表头）：
          每容器一张卡：容器标签 + 容器名 + 状态标签 / 镜像抓取策略 + 镜像 /
          当前状态 Started·Ready + StartedAt / 文件浏览器·下载日志·追踪日志·bash·批量执行 /
          端口列表。原版只对 Pod 渲染（43 双侧实测 30895）。
        -->
        <PodContainerCards
          v-if="isPod"
          :pod="detail"
          :on-batch="openBatchExec"
          :on-download-logs="openContainerDownloadLogs"
          :on-files="openContainerFiles"
          :on-logs="openContainerLogs"
          :on-tail="openContainerTailLogs"
          :on-terminal="openContainerTerminal"
        />

        <!--
          状态条件：原版只在 Pod 详情里的「所在节点/容器组IP/状态/重启策略」
          描述之后列出时序行（PodDetailsCondition），**没有「状态条件」标题**，
          其它资源详情不渲染此块（43 实测：Deployment 详情无该块）。
        -->
        <PodConditionTimeline
          v-if="isPod && conditions.length > 0"
          class="mt-3"
          :conditions="conditions"
        />

        <!--
          发布版本历史 + 副本集明细（仅工作负载）。
          原版实测（43，Deployment 详情）：
          「发布版本 11 #17 6 天前 当前 …」＋「副本集 xxx 对应的容器组 …」。
        -->
        <template v-if="isDeployment && replicaSets.length > 0">
          <WorkloadRevisions
            :workload="detail"
            :replica-sets="replicaSets"
            :rolling-back="rollingBack"
            @rollback="onRollback"
            @remove="onRemoveReplicaSet"
            @view-yaml="onViewReplicaSetYaml"
          />

          <WorkloadReplicaSets
            :replica-sets="replicaSets"
            :pods="workloadPods"
            :remove-pod="onRemovePod"
          />
        </template>

        <!--
          StatefulSet「发布版本」版本视图卡（原版 sts-workbench，43 实测 30895）：
          「发布版本 共 5 个 · 上限 5 / 全部容器组 1 个 / #5 77dfc9 当前 … 查看版本参数 ›」
          ＋ 该 StatefulSet 的容器组（pods-root）。
        -->
        <template v-if="isStatefulSet && detail">
          <StatefulSetRevisions
            v-if="controllerRevisions.length > 0"
            v-model:selected="stsSelectedRevision"
            :controller-revisions="controllerRevisions"
            :pods="workloadOwnPods"
            :workload="detail"
          />
          <PodsRootCard
            :cluster-id="target.clusterId"
            :pods="
              stsSelectedRevision
                ? workloadOwnPods.filter(
                    (p) =>
                      p?.metadata?.labels?.['controller-revision-hash'] ===
                      stsSelectedRevision,
                  )
                : workloadOwnPods
            "
            show-revision
            @debug-pod="openDebugForPod"
            @remove-pod="onRemovePod"
            @view-yaml="onViewPodYaml"
          />
        </template>

        <!--
          DaemonSet 的容器组卡（原版 pods-root，43 实测 30895）：
          「名称 就绪 deepflow-agent-qcgc7 #5bf7fc 10 天前 C 10.42.218.200 H 10.60.226.43」。
        -->
        <PodsRootCard
          v-if="isDaemonSet && detail"
          :cluster-id="target.clusterId"
          :pods="workloadOwnPods"
          show-revision
          @debug-pod="openDebugForPod"
          @remove-pod="onRemovePod"
          @view-yaml="onViewPodYaml"
        />

        <!-- Job 的容器组卡（原版 pods-root, 43 实测 30895）。 -->
        <PodsRootCard
          v-if="isJob && detail"
          :cluster-id="target.clusterId"
          :pods="jobPods"
          @debug-pod="openDebugForPod"
          @remove-pod="onRemovePod"
          @view-yaml="onViewPodYaml"
        />

        <!-- CronJob：「定时任务 N 的任务」列表 + 选中 Job 的描述 + 其容器组卡。 -->
        <CronJobJobs
          v-if="isCronJob && detail"
          :cluster-id="target.clusterId"
          :cron-job="detail"
          :namespace="target.namespace"
          @debug-pod="openDebugForPod"
          @remove-pod="onRemovePod"
          @view-yaml="onViewPodYaml"
        />

        <!--
          临时容器入口（原版 ephemeral-container-actions，仅 Pod，文案「调试容器」）。
          原版没有「变更历史」「重启工作负载」「修改镜像 tag」「容器文件」「端口代理」
          这些底部按钮块（43 实测 30895：Deployment / Pod / Service 详情页均无）。
        -->
        <div v-if="isPod" class="ops">
          <el-button
            data-testid="btn-pod-debug"
            size="small"
            type="primary"
            @click="debugVisible = true"
          >
            调试容器
          </el-button>
        </div>

        <!-- 监控面板只对 Pod / Node 渲染（原版 MetricsPanel 的 targetType 收敛） -->
        <MetricsPanel
          v-if="target.resource === 'pods'"
          :cluster-id="target.clusterId"
          :target-name="target.name"
          :target-namespace="target.namespace"
          target-type="pod"
        />
        <MetricsPanel
          v-else-if="target.resource === 'nodes'"
          :cluster-id="target.clusterId"
          :target-name="target.name"
          :target-namespace="target.namespace"
          target-type="node"
        />
      </template>

      <!-- YAML（只读编辑器，原版 CodeEditor language=yaml readonly） -->
      <YamlViewer v-else-if="tab === 'yaml'" :value="yamlText" />

      <!--
        网络页签（原版 KbNetworkPanel）。
        原版只在 apps 组的三种工作负载上出现（networkRelations.js 的 ea()）。
      -->
      <WorkloadNetworkPanel
        v-else-if="tab === 'network'"
        :workload="detail"
        :services="networkServices"
        :endpoints="networkEndpoints"
        :loading="networkLoading"
        @refresh="loadNetwork"
        @open-relation="switchTab('relation')"
      />

      <!-- 关联资源 -->
      <section v-else class="block relation">
        <!-- 关系图：前端按关系规则自算（原版是后端 relations 接口） -->
        <RelationGraph
          :api-version="detail.apiVersion"
          :cluster-id="target.clusterId"
          :focus-name="target.name"
          :focus-uid="detail.metadata?.uid ?? ''"
          :kind="detail.kind ?? ''"
          :namespace="target.namespace"
        />

        <h3 class="block__title mt-4">归属链（由近及远）</h3>
        <el-empty
          v-if="ownerChainRoutes.length === 0"
          description="该对象没有归属对象"
          :image-size="60"
        />
        <ul v-else class="owners">
          <li v-for="owner in ownerChainRoutes" :key="owner.uid">
            <el-link
              v-if="owner.route"
              type="primary"
              @click="router.push(owner.route)"
            >
              {{ owner.kind }} / {{ owner.name }}
            </el-link>
            <span v-else>{{ owner.kind }} / {{ owner.name }}</span>
          </li>
        </ul>

        <template v-if="podSelector">
          <h3 class="block__title">由该工作负载管理的容器组</h3>
          <el-button
            :loading="derivedLoading"
            size="small"
            @click="loadDerivedPods"
          >
            按标签选择器查询（{{ podSelector }}）
          </el-button>
          <el-table
            v-if="derivedPods.length > 0"
            class="mt-3"
            :data="derivedPods"
            border
            size="small"
          >
            <el-table-column label="名称" width="280">
              <template #default="{ row }">
                {{ row?.metadata?.name }}
              </template>
            </el-table-column>
            <el-table-column label="阶段" width="110">
              <template #default="{ row }">
                {{ row?.status?.phase }}
              </template>
            </el-table-column>
            <el-table-column label="节点">
              <template #default="{ row }">
                {{ row?.spec?.nodeName }}
              </template>
            </el-table-column>
          </el-table>
        </template>

        <template v-if="isPod && podNodeName">
          <h3 class="block__title">所在节点</h3>
          <el-link
            type="primary"
            @click="
              router.push(
                `/k8s/${target.clusterId}/api/v1/nodes/${podNodeName}`,
              )
            "
          >
            {{ podNodeName }}
          </el-link>
        </template>
      </section>
    </template>

    <el-empty v-else-if="!loading && !error" description="暂无数据" />

    <DeleteK8sObjectDialog
      v-model="deleteVisible"
      :api-version="detail?.apiVersion ?? ''"
      :cluster-id="target.clusterId"
      :cluster-name="clusterName || target.clusterId"
      :namespace="target.namespace"
      :object-name="target.name"
      :object-path="objectPath"
      :resource="target.resource"
      @deleted="onDeleted"
    />

    <RestartWorkloadDialog
      v-model="restartVisible"
      :api-version="detail?.apiVersion"
      :cluster="target.clusterId"
      :kind="workloadKind"
      :name="target.name"
      :namespace="target.namespace"
      :object-kind="detail?.kind"
    />
    <UpdateImageTagDialog
      v-model="imageTagVisible"
      :cluster="target.clusterId"
      :kind="workloadKind"
      :name="target.name"
      :namespace="target.namespace"
      :workload="detail"
    />
    <NodeShellDialog
      v-if="isNode"
      v-model="nodeShellVisible"
      :cluster-id="target.clusterId"
      :node-name="target.name"
    />
    <NodeDrainDialog
      v-if="isNode"
      v-model="nodeDrainVisible"
      :cluster-id="target.clusterId"
      :node-name="target.name"
      @done="onNodeDrainDone"
    />

    <DebugContainerDialog
      v-model="debugVisible"
      :cluster-id="target.clusterId"
      :namespace="debugTarget.namespace || target.namespace"
      :pod-name="debugTarget.name || target.name"
    />
    <PodFilesDialog
      v-model="filesVisible"
      :cluster-id="target.clusterId"
      :containers="containerNames"
      :initial-container="filesContainer"
      :namespace="target.namespace"
      :pod-name="target.name"
    />
    <ServiceProxyDialog
      v-model="proxyVisible"
      :cluster-id="target.clusterId"
      :initial-port="proxyPort"
      :name="target.name"
      :namespace="target.namespace"
      :resource="proxyResource"
    />

    <!--
      CI/CD 集成（原版 CICD 面板）。
      原版给出可直接复制执行的脚本（改镜像 tag / 重启工作负载）。
    -->
    <el-dialog v-model="cicdVisible" title="CI/CD 集成脚本" width="760px">
      <el-alert
        type="info"
        :closable="false"
        title="以下脚本可由流水线直接执行，用于改镜像 tag 与重启工作负载。"
      />
      <div class="cicd-block">
        <h4 class="cicd-block__title">更新镜像版本的脚本</h4>
        <pre class="raw">{{ cicdScripts.image }}</pre>
        <el-button
          type="primary"
          plain
          size="small"
          @click="copyCicdScript('image')"
        >
          复制
        </el-button>
      </div>
      <div class="cicd-block">
        <h4 class="cicd-block__title">重启 {{ detail?.kind }} 的脚本</h4>
        <pre class="raw">{{ cicdScripts.restart }}</pre>
        <el-button
          type="primary"
          plain
          size="small"
          @click="copyCicdScript('restart')"
        >
          复制
        </el-button>
      </div>
    </el-dialog>

    <!-- YAML 编辑（原版头部的 YAML 按钮 → KbCodeEditorDialog） -->
    <YamlEditorDialog
      v-model="yamlDialogVisible"
      :saving="yamlSaving"
      :title="`编辑 YAML · ${target.name}`"
      :value="yamlText"
      @save="onSaveYaml"
    />

    <!-- 批量执行（原版容器块的 BatchExecDialog） -->
    <PodBatchExecDialog
      v-model="batchExecVisible"
      :cluster-id="target.clusterId"
      :container-name="batchExecContainer"
      :namespace="target.namespace"
      :pods="batchExecPods"
      :workload-name="batchExecWorkload"
    />

    <!-- 副本集 YAML（原版「查看副本集 YAML」） -->
    <el-dialog
      v-model="replicaSetYamlVisible"
      title="副本集 YAML"
      width="760px"
    >
      <pre class="raw">{{ replicaSetYaml }}</pre>
    </el-dialog>
  </div>
</template>

<style scoped>
/* 错误信息面板（原版错误页形态） */
.error-detail__title {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.error-detail__pre {
  max-height: 240px;
  margin: 0;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}

.error-detail__hint {
  margin-top: 8px;
  font-size: 13px;
  color: var(--el-color-danger);
}

.resource-detail {
  padding: 12px;
}

.mb-4 {
  margin-bottom: 16px;
}

.crumbs {
  margin-bottom: 8px;
}

.head {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
}

/* 副本数步进器（原版头部 2 / 2 ▲▼） */
.head__scale {
  display: inline-flex;
  gap: 2px;
  align-items: center;
  margin-right: 8px;
}

.head__scale-num {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-regular);
}

.head__scale-btn {
  min-width: 18px;
  height: 18px;
  padding: 0 2px;
  font-size: 10px;
  line-height: 1;
}

/* 「更多」按钮上的项数徽标（原版：更多 6） */
.more__count {
  padding: 0 5px;
  margin-left: 4px;
  font-size: 11px;
  line-height: 16px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
  border-radius: 8px;
}

.head__name {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.head__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 6px;
}

.head__owner {
  font-size: 13px;
}

.view-switch {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.block {
  margin-top: 16px;
}

.block__title {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.ops {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0 8px;
}

.owners {
  padding-left: 18px;
  margin: 0;
}

.mt-3 {
  margin-top: 12px;
}

.raw {
  margin: 0;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}

.mt-4 {
  margin-top: 16px;
}

/* 元信息的「更多细节」块（原版 K8sMetadata 的 kv 布局）。 */
.meta-tech {
  margin-top: 8px;
}

.meta-kv {
  padding: 8px 12px;
  margin-top: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.meta-kv__label {
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.meta-kv__empty {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.meta-kv__list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.meta-kv__list--row {
  flex-flow: row wrap;
  gap: 6px;
}

.meta-kv__item {
  display: flex;
  gap: 8px;
  font-size: 12px;
}

.meta-kv__key {
  flex: 0 0 220px;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}

.meta-kv__val {
  flex: 1;
  min-width: 0;
  word-break: break-all;
}

.meta-kv__val--wrap {
  white-space: pre-wrap;
}

/* 事件区的「查看更多」。 */
.block__more {
  margin-top: 8px;
  text-align: center;
}
</style>
