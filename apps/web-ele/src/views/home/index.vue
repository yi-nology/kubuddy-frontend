<script setup lang="ts">
/**
 * KuBuddy 首页 / 集群总览（逐结构对齐原版 Kuboard v4.3.7.1 的 home/index）。
 *
 * 原版结构（assets/js/index-BvW7psOp.js）：
 *
 *   div.home-dashboard
 *     ├ section.dashboard-section  集群概览（section-head + cluster-cards）
 *     ├ [选中集群存在时]
 *     │   ├ div.stale-banner       集群清单刷新失败时的过期提示
 *     │   ├ ClusterProblemPanel    集群不健康 ⇒ 替代 KPI / 资源用量两段
 *     │   ├ section.dashboard-section  当前集群概览（5 张 KbStatCard）
 *     │   ├ section.dashboard-section  资源用量（双 KbGauge + 双 KbSparkline）
 *     │   └ div.dashboard-grid     左：资源对象计数 / 节点 Pod 分布
 *     │                            右：异常工作负载 / 最近事件
 *
 * 取数（全部走后端缓存接口，与原版同源）：
 *   · select-cluster?includeAllImportStatus=true → 集群清单（名称 / 版本 / 健康态）
 *   · cache-status × 7                         → 集群健康徽标
 *   · cache-data-count                         → 资源对象计数
 *   · pod-count-on-nodes                       → 节点 Pod 分布（同时是「节点」KPI 口径）
 *   · cluster-cache（6 类 onlyAbnormal）        → 异常工作负载（round-robin 合并）
 *   · cluster-cache（events 最近 10 条）        → 最近事件 + 告警事件 KPI
 *   · /k8s-api/{id}/api/v1/nodes + metrics-server/nodes → 集群 CPU / 内存用量
 */
import type { CacheItem, ClusterUsage, ResourceProblemRow } from './helpers';

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { Page } from '@kubuddy/common-ui';

import {
  getCacheDataCount,
  getCacheStatus,
  getPodCountOnNodes,
  listClusterCache,
  selectCluster,
} from '#/api/core/cluster';
import { k8sNodes } from '#/api/core/k8s';
import { metricsServerNodes } from '#/api/core/metrics';
import { useClusterStore } from '#/store/cluster';
import { useMenuStore } from '#/store/menu';
import { createLogger } from '#/utils/logger';

import AbnormalWorkloadList from './components/AbnormalWorkloadList.vue';
import ClusterCard from './components/ClusterCard.vue';
import ClusterProblemPanel from './components/ClusterProblemPanel.vue';
import KbGauge from './components/KbGauge.vue';
import KbSparkline from './components/KbSparkline.vue';
import KbStatCard from './components/KbStatCard.vue';
import NodePodChart from './components/NodePodChart.vue';
import RecentEvents from './components/RecentEvents.vue';
import ResourceCountChart from './components/ResourceCountChart.vue';
import { HEALTH_STATUS, HOME_TEXT } from './constants';
import {
  clusterProblemKind,
  computeClusterUsage,
  formatCores,
  formatGiB,
  formatPercent,
  podCountOnNodes,
  toneForPercent,
  warningEventCount,
} from './helpers';

import './styles/home.css';

defineOptions({ name: 'KubuddyHome' });

const log = createLogger('view.home');

/** 原版用于判定集群健康徽标的 7 类资源。 */
const HEALTH_RESOURCES = [
  { apiGroup: '', resource: 'pods' },
  { apiGroup: '', resource: 'namespaces' },
  { apiGroup: '', resource: 'events' },
  { apiGroup: 'apps', resource: 'deployments' },
  { apiGroup: 'apps', resource: 'statefulsets' },
  { apiGroup: 'apps', resource: 'daemonsets' },
  { apiGroup: 'apiextensions.k8s.io', resource: 'customresourcedefinitions' },
];

/** 原版的 6 类异常工作负载来源（数组顺序 = round-robin 交错顺序）。 */
const ABNORMAL_SOURCES = [
  { apiGroup: 'apps', resource: 'deployments' },
  { apiGroup: 'apps', resource: 'statefulsets' },
  { apiGroup: 'apps', resource: 'daemonsets' },
  { apiGroup: '', resource: 'pods' },
  { apiGroup: 'batch', resource: 'jobs' },
  { apiGroup: 'batch', resource: 'cronjobs' },
];

/** 原版每类负载取 10 条、最多合并 50 条。 */
const PAGE_SIZE = 10;
const MAX_ABNORMAL = 50;

/** 资源用量采样：15s 一次、保留最近 30 个点（原版 Ha / Me）。 */
const SAMPLE_INTERVAL_MS = 15_000;
const SAMPLE_CAPACITY = 30;

interface ClusterBrief {
  healthStatus?: string;
  id: string;
  importStatus?: string;
  name: string;
  version?: string;
}

interface CountItem {
  apiGroup?: string;
  count?: number;
  resource?: string;
}

interface NodePodItem {
  count?: number;
  nodeName?: string;
}

type LoadState = 'error' | 'loading' | 'ready';

const router = useRouter();
const menuStore = useMenuStore();
const clusterStore = useClusterStore();

const clusters = ref<ClusterBrief[]>([]);
const clustersLoaded = ref(false);
const clustersError = ref(false);
const clustersLoading = ref(false);
const clustersErrorReason = ref('');

/** clusterId → 'error' | 'ready' | 'unknown' */
const healthStatus = ref<Record<string, string>>({});
const selectedId = ref('');

const counts = ref<CountItem[] | null>(null);
const countsLoading = ref(false);
const countsError = ref(false);
const nodePods = ref<NodePodItem[] | null>(null);
const nodePodsLoading = ref(false);
const nodePodsError = ref(false);
const abnormalItems = ref<CacheItem[]>([]);
const abnormalLoading = ref(false);
const abnormalError = ref(false);
const abnormalTruncated = ref(false);
const eventItems = ref<CacheItem[]>([]);
const eventsLoading = ref(false);
const eventsError = ref(false);

/** 集群用量（节点容量 + metrics-server 用量）。 */
const usage = ref<ClusterUsage | null>(null);
const usageLoading = ref(false);
const nodeAccessDenied = ref(false);
/** 资源用量趋势采样（CPU / 内存）。 */
const cpuSeries = ref<number[]>([]);
const memorySeries = ref<number[]>([]);
let sampleTimer: ReturnType<typeof setInterval> | undefined;

/**
 * 可访问集群。
 *
 * 原版口径：授权规则里 scopeType ∈ {cluster, namespace} 且 scopeCluster 为 '*'
 * 或命中该集群 id；scopeType='kuboard' 的规则不算集群授权。
 */
const accessibleClusters = computed<ClusterBrief[]>(() => {
  const rules = (menuStore.accessRules ?? []) as Array<{
    scopeCluster?: string;
    scopeType?: string;
  }>;
  let wildcard = false;
  const allowed = new Set<string>();
  for (const r of rules) {
    if (r.scopeType === 'kuboard') continue;
    if (r.scopeType !== 'cluster' && r.scopeType !== 'namespace') continue;
    if (!r.scopeCluster) continue;
    if (r.scopeCluster === '*') wildcard = true;
    else allowed.add(r.scopeCluster);
  }
  const list = clusters.value.map((c) => ({
    ...c,
    healthStatus:
      c.healthStatus || healthStatus.value[c.id] || HEALTH_STATUS.unknown,
  }));
  return list.filter((c) => wildcard || allowed.has(c.id));
});

const selectedCluster = computed(
  () => accessibleClusters.value.find((c) => c.id === selectedId.value) ?? null,
);

const selectedHealthy = computed(() => {
  const c = selectedCluster.value;
  return c ? clusterProblemKind(c) === 'healthy' : false;
});

/** 集群概览右上角汇总（原版 je）。 */
const clusterSummary = computed(() => {
  const total = accessibleClusters.value.length;
  const abnormal = accessibleClusters.value.filter(
    (c) => clusterProblemKind(c) !== 'healthy',
  ).length;
  return abnormal > 0
    ? HOME_TEXT.clusterSummaryAbnormal(total, abnormal)
    : HOME_TEXT.clusterSummaryHealthy(total);
});

/** cache-status 原始明细（原版 J：clusterId → 该集群的全部资源状态项）。 */
const healthItems = ref<Record<string, any[]>>({});

/** 集群卡片上的「N 项同步异常」（原版 Oe：按集群统计 error 资源数）。 */
const healthItemCount = ref<Record<string, number>>({});
function issueCountOf(clusterId: string): number {
  return healthItemCount.value[clusterId] ?? 0;
}

/**
 * 当前集群的同步异常资源（原版 Re()）：healthStatus=error 或
 * fullSyncStatus / incrementalSyncStatus = failed 的缓存项，按组名+资源名排序。
 */
const resourceProblems = computed<ResourceProblemRow[]>(() => {
  const items = healthItems.value[selectedId.value] ?? [];
  return items
    .filter(
      (it) =>
        it.healthStatus === 'error' ||
        it.fullSyncStatus === 'failed' ||
        it.incrementalSyncStatus === 'failed',
    )
    .map((it) => ({
      apiGroup: it.k8sApiGroup || '',
      failureInfo: it.failureInfo ?? null,
      fullSyncStatus: it.fullSyncStatus,
      incrementalSyncStatus: it.incrementalSyncStatus,
      key: `${it.clusterId || ''}|${it.k8sApiGroup || ''}|${it.k8sResourceName || ''}`,
      objectCount: (() => {
        if (typeof it.cachedRows === 'number' && it.cachedRows > 0)
          return it.cachedRows;
        if (typeof it.objectCount === 'number') return it.objectCount;
        return undefined;
      })(),
      reason: it.healthStatusReason,
      resource: it.k8sResourceName || '',
    }))
    .toSorted((a, b) =>
      a.apiGroup === b.apiGroup
        ? a.resource.localeCompare(b.resource)
        : a.apiGroup.localeCompare(b.apiGroup),
    )
    .filter(
      (row, index, arr) => arr.findIndex((r) => r.key === row.key) === index,
    );
});

const clustersState = computed<LoadState>(() => {
  if (accessibleClusters.value.length > 0) return 'ready';
  if (clustersError.value) return 'error';
  return clustersLoaded.value ? 'ready' : 'loading';
});

/** 节点 KPI：节点数 & 容器组数（原版 Ve / me）。 */
const nodeCount = computed<null | number>(() => nodePods.value?.length ?? null);
const podsTotal = computed<null | number>(() =>
  podCountOnNodes(nodePods.value),
);
const podsHint = computed(() => {
  if (nodePodsLoading.value || podsTotal.value === null) return '';
  return HOME_TEXT.kpiPodsHint(podsTotal.value);
});

const cpuValue = computed(() =>
  usage.value?.available ? formatPercent(usage.value.cpuPercent) : '—',
);
const memoryValue = computed(() =>
  usage.value?.available ? formatPercent(usage.value.memoryPercent) : '—',
);

/** 用量不可用时的统一副文案（原版 he）。 */
function unavailableHint(): string {
  const u = usage.value;
  const metricsHint = HOME_TEXT.kpiMetricsUnavailable;
  if (!u || u.cpuTotalMilli <= 0) {
    return nodeAccessDenied.value ? HOME_TEXT.kpiNodeNoAccess : metricsHint;
  }
  return `${HOME_TEXT.kpiCapacityHint(formatCores(u.cpuTotalMilli), formatGiB(u.memoryTotalBytes))} · ${metricsHint}`;
}

const cpuHint = computed(() => {
  if (usageLoading.value) return '';
  const u = usage.value;
  if (!u?.available) return unavailableHint();
  return HOME_TEXT.kpiCpuHint(
    formatCores(u.cpuUsedMilli),
    formatCores(u.cpuTotalMilli),
  );
});

const memoryHint = computed(() => {
  if (usageLoading.value) return '';
  const u = usage.value;
  if (!u?.available) return unavailableHint();
  return HOME_TEXT.kpiMemoryHint(
    formatGiB(u.memoryUsedBytes),
    formatGiB(u.memoryTotalBytes),
  );
});

const cpuTone = computed<'danger' | 'primary' | 'warning'>(() =>
  usage.value?.available ? toneForPercent(usage.value.cpuPercent) : 'primary',
);
const memoryTone = computed<'danger' | 'primary' | 'warning'>(() =>
  usage.value?.available
    ? toneForPercent(usage.value.memoryPercent)
    : 'primary',
);
const usageAvailable = computed(() => usage.value?.available === true);

const abnormalCount = computed(() => abnormalItems.value.length);
const abnormalValue = computed(() =>
  abnormalTruncated.value ? `${abnormalCount.value}+` : abnormalCount.value,
);
const abnormalHint = computed(() => {
  if (abnormalLoading.value) return '';
  if (abnormalError.value) return HOME_TEXT.loadFailed;
  return abnormalCount.value > 0
    ? HOME_TEXT.kpiAbnormalHint(abnormalCount.value)
    : HOME_TEXT.noAbnormalWorkloads;
});

const warningCount = computed(() => warningEventCount(eventItems.value));
const eventsHint = computed(() => {
  if (eventsLoading.value) return '';
  if (eventsError.value) return HOME_TEXT.loadFailed;
  if (eventItems.value.length === 0) return HOME_TEXT.noRecentEvents;
  return HOME_TEXT.kpiEventsHint(eventItems.value.length);
});

/** 集群清单（select-cluster：id / name / version / 健康态）。 */
async function loadClusters() {
  clustersLoading.value = true;
  clustersError.value = false;
  try {
    const res = await selectCluster({ includeAllImportStatus: true });
    clusters.value = Array.isArray(res)
      ? res.map((c: any) => ({
          healthStatus: c?.healthStatus ?? '',
          id: c?.id ?? c?.uid ?? '',
          importStatus: c?.importStatus ?? '',
          name: c?.name ?? '',
          version: c?.version ?? '',
        }))
      : [];
    clustersLoaded.value = true;
    clustersErrorReason.value = '';
  } catch (error: any) {
    clustersError.value = true;
    const status = error?.response?.status;
    clustersErrorReason.value =
      typeof status === 'number' && status > 0
        ? `HTTP ${status}`
        : HOME_TEXT.networkError;
  } finally {
    clustersLoading.value = false;
  }
}

/** 集群健康状态：对 7 类资源并行取 cache-status，按 clusterId 聚合。 */
async function loadHealthStatus() {
  const settled = await Promise.allSettled(
    HEALTH_RESOURCES.map((r) => getCacheStatus(r)),
  );
  const byCluster = new Map<string, string[]>();
  const itemCounts: Record<string, number> = {};
  const rawItems: Record<string, any[]> = {};
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue;
    for (const it of (s.value as any)?.items ?? []) {
      if (!it?.clusterId) continue;
      const bucket = (rawItems[it.clusterId] ??= []);
      bucket.push(it);
      if (it.healthStatus === HEALTH_STATUS.error) {
        itemCounts[it.clusterId] = (itemCounts[it.clusterId] ?? 0) + 1;
      }
      if (!it?.healthStatus) continue;
      const list = byCluster.get(it.clusterId) ?? [];
      list.push(it.healthStatus);
      byCluster.set(it.clusterId, list);
    }
  }
  healthItems.value = rawItems;
  healthItemCount.value = itemCounts;
  const map: Record<string, string> = {};
  for (const [cid, list] of byCluster) {
    if (list.includes(HEALTH_STATUS.error)) map[cid] = HEALTH_STATUS.error;
    else if (list.every((s) => s === HEALTH_STATUS.ready))
      map[cid] = HEALTH_STATUS.ready;
    else map[cid] = HEALTH_STATUS.unknown;
  }
  healthStatus.value = map;
}

/** 资源对象计数（一次取全，含全部 namespaced 缓存资源）。 */
async function loadCounts(clusterId: string) {
  countsLoading.value = true;
  countsError.value = false;
  counts.value = null;
  try {
    const res = await getCacheDataCount({ clusterId });
    counts.value = Array.isArray(res) ? res : [];
  } catch {
    counts.value = null;
    countsError.value = true;
  } finally {
    countsLoading.value = false;
  }
}

/** 节点 Pod 分布（同时提供「节点」KPI 的节点数与容器组数）。 */
async function loadNodePods(clusterId: string) {
  nodePodsLoading.value = true;
  nodePodsError.value = false;
  nodePods.value = null;
  try {
    const res = await getPodCountOnNodes({ clusterId });
    nodePods.value = Array.isArray(res) ? res : [];
  } catch {
    nodePods.value = null;
    nodePodsError.value = true;
  } finally {
    nodePodsLoading.value = false;
  }
}

/**
 * 集群用量：节点容量（/k8s-api nodes）+ metrics-server 用量。
 * metrics-server 失败时后端仍返回 HTTP 200 + errorCode ⇒ 必须判 errorCode。
 */
async function loadUsage(clusterId: string) {
  usageLoading.value = true;
  usage.value = null;
  nodeAccessDenied.value = false;
  let nodes: any[] = [];
  try {
    const res = await k8sNodes(clusterId);
    nodes = res?.items ?? [];
  } catch {
    nodeAccessDenied.value = true;
  }
  let metricsItems: any[] = [];
  try {
    const res = await metricsServerNodes(clusterId);
    if (res && !res.errorCode) metricsItems = res.response?.items ?? [];
  } catch {
    /* metrics-server 不可用 ⇒ 用量不可用（不视为错误） */
  }
  usage.value = computeClusterUsage(nodes, metricsItems);
  pushSample();
  usageLoading.value = false;
}

/**
 * 异常工作负载：6 类资源并行取（onlyAbnormal + abnormalWorkloadFirst），
 * 每类取 10 条，然后 **round-robin 交错合并**（避免某一类刷屏），
 * 合并上限 50 条；达到上限 ⇒ 显示「仅显示前 N 条」。
 */
async function loadAbnormal(clusterId: string) {
  abnormalLoading.value = true;
  abnormalError.value = false;
  abnormalItems.value = [];
  abnormalTruncated.value = false;
  try {
    const settled = await Promise.allSettled(
      ABNORMAL_SOURCES.map((s) =>
        listClusterCache({
          abnormalWorkloadFirst: 'true',
          apiGroup: s.apiGroup,
          clusterId,
          namespaced: 'true',
          onlyAbnormal: 'true',
          pageNum: 1,
          pageSize: PAGE_SIZE,
          resource: s.resource,
        }),
      ),
    );
    abnormalError.value = settled.every((s) => s.status === 'rejected');
    const lists: CacheItem[][] = settled.map((s) => {
      if (s.status === 'rejected') return [];
      const res = s.value as any;
      const list = res?.list ?? res?.data?.list ?? [];
      return Array.isArray(list) ? list : [];
    });
    const merged: CacheItem[] = [];
    for (let i = 0; i < PAGE_SIZE && merged.length < MAX_ABNORMAL; i++) {
      for (const list of lists) {
        const item = list[i];
        if (item) {
          merged.push(item);
          if (merged.length >= MAX_ABNORMAL) break;
        }
      }
    }
    abnormalTruncated.value = merged.length >= MAX_ABNORMAL;
    abnormalItems.value = merged.slice(0, MAX_ABNORMAL);
  } catch {
    abnormalItems.value = [];
    abnormalError.value = true;
  } finally {
    abnormalLoading.value = false;
  }
}

/** 最近事件（按 lastTimestamp 倒序取 10 条）。 */
async function loadEvents(clusterId: string) {
  eventsLoading.value = true;
  eventsError.value = false;
  eventItems.value = [];
  try {
    const res = (await listClusterCache({
      apiGroup: '',
      clusterId,
      namespaced: 'true',
      orderBy: 'lastTimestamp,desc',
      pageNum: 1,
      pageSize: 10,
      resource: 'events',
    })) as any;
    const list = res?.list ?? res?.data?.list ?? [];
    eventItems.value = Array.isArray(list) ? list : [];
  } catch {
    eventItems.value = [];
    eventsError.value = true;
  } finally {
    eventsLoading.value = false;
  }
}

/** 资源用量趋势采样（原版 Ga：15s 一次，容量 30）。 */
function pushSample() {
  const u = usage.value;
  if (!u?.available) return;
  cpuSeries.value = [...cpuSeries.value, u.cpuPercent].slice(-SAMPLE_CAPACITY);
  memorySeries.value = [...memorySeries.value, u.memoryPercent].slice(
    -SAMPLE_CAPACITY,
  );
}

async function loadAll(clusterId: string) {
  await Promise.allSettled([
    loadCounts(clusterId),
    loadNodePods(clusterId),
    loadAbnormal(clusterId),
    loadEvents(clusterId),
    loadUsage(clusterId),
  ]);
}

/**
 * 行点击跳对象详情页。
 *
 * ⚠️ 对齐原版：原版先查路由表，**详情页路由不存在就不跳**
 *    ⇒ 这里用 router.resolve().matched 判存在性。
 */
function goDetail(path: string) {
  const resolved = router.resolve(path);
  if (resolved.matched.length === 0) {
    log.warn('详情页路由不存在，已忽略跳转', { path });
    return;
  }
  router.push(path).catch(() => {
    /* 导航失败静默忽略 */
  });
}

/** 「查看集群」跳转集群同步页（原版：/cluster/clusters/{id}?tab=sync）。 */
function goCluster(id: string) {
  if (!id) return;
  router.push(`/cluster/clusters/${id}?tab=sync`).catch(() => {
    /* 导航失败静默忽略 */
  });
}

/** 重启同步 / 数据刷新后重新拉取（问题面板 onUpdated）。 */
async function refreshSelected() {
  await loadClusters();
  await loadHealthStatus();
  if (selectedId.value && selectedHealthy.value) {
    cpuSeries.value = [];
    memorySeries.value = [];
    await loadAll(selectedId.value);
  }
}

// 选中集群变化 ⇒ 重新拉各模块数据（原版 watch selectedId）。
const loadedClusterId = ref('');
watch(selectedId, (id) => {
  if (!id) return;
  if (loadedClusterId.value === id) return;
  loadedClusterId.value = id;
  cpuSeries.value = [];
  memorySeries.value = [];
  void loadHealthStatus();
  void loadAll(id);
});

/**
 * 默认选中的集群：**全站「当前集群」优先**，不在可访问集合里才退到第一个。
 *
 * 2026-12-07 实测到的内部不一致：复刻在 43 上导入 4 个集群，页头/资源页用当前集群
 * （localStorage `kubuddy-current-cluster`），首页原先一律取 `list[0]` ⇒ 页头写 A、
 * 首页卡片与「异常工作负载」面板显示 B（同一台 Pod 在原版首页可见、在复刻首页看不到）。
 * 原版只有一个集群，看不出这个分叉；多集群下必现。
 */
function pickDefaultClusterId(list: ClusterBrief[]): string {
  if (list.length === 0) return '';
  const current = clusterStore.currentId;
  if (current && list.some((c) => c.id === current)) return current;
  return list[0]?.id ?? '';
}

// 可访问集群就绪后自动选中（当前集群优先，见 pickDefaultClusterId）
watch(
  accessibleClusters,
  async (list) => {
    if (selectedId.value || list.length === 0) return;
    // ⚠️ 这个 watcher 在「集群列表到达」时就触发，此刻 clusterStore 往往还没初始化
    //   （currentId 为空）⇒ 必须等它把 localStorage 里上次的选择读出来再定默认值，
    //    否则会退化成「第一个可访问集群」，与页头/资源页的当前集群不一致。
    if (!clusterStore.currentId) await clusterStore.ensureClusterId();
    if (selectedId.value) return;
    const picked = pickDefaultClusterId(accessibleClusters.value);
    if (picked) selectedId.value = picked;
  },
  { immediate: true },
);

onMounted(async () => {
  await Promise.allSettled([loadClusters(), loadHealthStatus()]);
  /**
   * 默认集群 = 全站「当前集群」（clusterStore.currentId），不是「可访问集群里的第一个」。
   *
   * 2026-12-07 实测到的内部不一致：复刻在 43 上导入了 4 个集群，页头/资源页用的是
   * 当前集群（localStorage 的 kubuddy-current-cluster，此处是 10.44.56.106），而首页仪表盘
   * 取 accessibleClusters[0] ⇒ 页头写 A、首页卡片显示 B。原版只有一个集群看不出，多集群下必现。
   * ⇒ 当前集群在可访问集合里就用它，否则才退到第一个。
   */
  // 先把「当前集群」取出来（store 未初始化时它会读 localStorage 里上次的选择）
  if (!clusterStore.currentId) await clusterStore.ensureClusterId();
  if (!selectedId.value) {
    const picked = pickDefaultClusterId(accessibleClusters.value);
    if (picked) selectedId.value = picked;
  }
  if (
    selectedId.value && // 集群清单晚于 watcher 就绪时补一次（watcher 只认 selectedId 的变更）。
    loadedClusterId.value !== selectedId.value
  ) {
    loadedClusterId.value = selectedId.value;
    void loadAll(selectedId.value);
  }
  sampleTimer = setInterval(pushSample, SAMPLE_INTERVAL_MS);
});

onBeforeUnmount(() => {
  if (sampleTimer) clearInterval(sampleTimer);
});
</script>

<template>
  <Page class="h-full" content-class="px-5 py-4">
    <div class="kb-home home-dashboard">
      <!-- 集群概览 -->
      <section class="dashboard-section">
        <div class="section-head">
          <span class="section-head__title">
            {{ HOME_TEXT.clusterCards }}
          </span>
          <span
            v-if="accessibleClusters.length > 0"
            class="section-head__meta"
            data-testid="dashboard-cluster-summary"
          >
            {{ clusterSummary }}
          </span>
        </div>
        <div v-if="accessibleClusters.length > 0" class="cluster-cards">
          <ClusterCard
            v-for="c in accessibleClusters"
            :key="c.id"
            :cluster-id="c.id"
            :cluster-name="c.name"
            :cluster-version="c.version ?? ''"
            :health-status="c.healthStatus ?? HEALTH_STATUS.unknown"
            :import-status="c.importStatus ?? ''"
            :is-selected="c.id === selectedId"
            :issue-count="issueCountOf(c.id)"
            :usage="c.id === selectedId ? usage : null"
            @select="selectedId = c.id"
          />
        </div>
        <div
          v-else-if="clustersState === 'loading'"
          class="cluster-cards"
          data-testid="dashboard-cluster-loading"
        >
          <div v-for="i in 3" :key="i" class="card">
            <el-skeleton :rows="2" animated />
          </div>
        </div>
        <div
          v-else-if="clustersState === 'error'"
          class="empty-state"
          data-testid="dashboard-cluster-error"
        >
          <el-empty :description="HOME_TEXT.clustersLoadFailed">
            <template #default>
              <p class="empty-state__hint">
                {{
                  HOME_TEXT.clustersLoadFailedHint(
                    clustersErrorReason || HOME_TEXT.networkError,
                  )
                }}
              </p>
              <el-button
                :loading="clustersLoading"
                type="primary"
                @click="refreshSelected"
              >
                {{ HOME_TEXT.retry }}
              </el-button>
            </template>
          </el-empty>
        </div>
        <div v-else class="empty-state">
          <el-empty :description="HOME_TEXT.noAccessibleClusters">
            <template #default>
              <p class="empty-state__hint">
                {{ HOME_TEXT.noAccessibleClustersHint }}
              </p>
            </template>
          </el-empty>
        </div>
      </section>

      <template v-if="selectedId">
        <div
          v-if="clustersError"
          class="stale-banner"
          data-testid="dashboard-stale-banner"
          role="status"
        >
          <span class="stale-banner__text">
            {{
              HOME_TEXT.dataMayBeStale(
                clustersErrorReason || HOME_TEXT.networkError,
              )
            }}
          </span>
          <el-button
            :loading="clustersLoading"
            link
            type="primary"
            @click="refreshSelected"
          >
            {{ HOME_TEXT.retry }}
          </el-button>
        </div>

        <!-- 集群不健康 ⇒ 问题面板替代 KPI / 资源用量 -->
        <ClusterProblemPanel
          v-if="!selectedHealthy && selectedCluster"
          :cluster="selectedCluster"
          :resource-problems="resourceProblems"
          @updated="refreshSelected"
          @view="goCluster(selectedId)"
        />

        <template v-else>
          <!-- 当前集群概览（5 张 KPI） -->
          <section class="dashboard-section" data-testid="dashboard-kpi">
            <div class="section-head">
              <span class="section-head__title">{{ HOME_TEXT.kpiTitle }}</span>
              <span class="section-head__meta">{{
                selectedCluster?.name
              }}</span>
            </div>
            <div class="kpi-grid">
              <KbStatCard
                data-testid="dashboard-kpi-nodes"
                :hint="podsHint"
                :label="HOME_TEXT.kpiNodes"
                :loading="nodePodsLoading"
                :value="nodeCount ?? ''"
                icon="monitor"
                tone="primary"
              />
              <KbStatCard
                data-testid="dashboard-kpi-cpu"
                :hint="cpuHint"
                :label="HOME_TEXT.kpiCpu"
                :loading="usageLoading"
                :muted="!usageAvailable && !usageLoading"
                :tone="usageAvailable ? cpuTone : 'primary'"
                :value="cpuValue"
                icon="cpu"
              />
              <KbStatCard
                data-testid="dashboard-kpi-memory"
                :hint="memoryHint"
                :label="HOME_TEXT.kpiMemory"
                :loading="usageLoading"
                :muted="!usageAvailable && !usageLoading"
                :tone="usageAvailable ? memoryTone : 'primary'"
                :value="memoryValue"
                icon="memory"
              />
              <KbStatCard
                data-testid="dashboard-kpi-abnormal"
                :hint="abnormalHint"
                :label="HOME_TEXT.kpiAbnormal"
                :loading="abnormalLoading"
                :tone="abnormalCount > 0 ? 'danger' : 'success'"
                :value="abnormalValue"
                icon="warning"
              />
              <KbStatCard
                data-testid="dashboard-kpi-events"
                :hint="eventsHint"
                :label="HOME_TEXT.kpiEvents"
                :loading="eventsLoading"
                :tone="warningCount > 0 ? 'warning' : 'success'"
                :value="warningCount"
                icon="bell"
              />
            </div>
          </section>

          <!-- 资源用量（双环 + 双趋势线） -->
          <section class="dashboard-section" data-testid="dashboard-usage">
            <div class="section-head">
              <span class="section-head__title">{{
                HOME_TEXT.usageTitle
              }}</span>
              <span class="section-head__meta">{{
                selectedCluster?.name
              }}</span>
            </div>
            <div class="card usage-panel">
              <template v-if="usageAvailable && usage">
                <div class="usage-panel__col">
                  <KbGauge
                    :percent="usage.cpuPercent"
                    :label="HOME_TEXT.usageCpu"
                    :detail="cpuHint"
                    :tone="cpuTone"
                    test-id="dashboard-gauge-cpu"
                  />
                  <KbSparkline
                    :points="cpuSeries"
                    :empty-text="HOME_TEXT.usageNotEnoughSamples"
                    :max="100"
                  />
                </div>
                <div class="usage-panel__col">
                  <KbGauge
                    :percent="usage.memoryPercent"
                    :label="HOME_TEXT.usageMemory"
                    :detail="memoryHint"
                    :tone="memoryTone"
                    test-id="dashboard-gauge-memory"
                  />
                  <KbSparkline
                    :points="memorySeries"
                    :empty-text="HOME_TEXT.usageNotEnoughSamples"
                    :max="100"
                  />
                </div>
              </template>
              <div
                v-else
                class="usage-panel__unavailable"
                data-testid="dashboard-usage-unavailable"
              >
                <span class="usage-panel__unavailable-title">
                  {{ HOME_TEXT.usageUnavailable }}
                </span>
                <span class="usage-panel__unavailable-hint">
                  {{ HOME_TEXT.usageUnavailableHint }}
                </span>
              </div>
            </div>
          </section>
        </template>

        <!-- 图表 + 列表 -->
        <div class="dashboard-grid">
          <div class="grid-col-left">
            <ResourceCountChart
              :data="counts"
              :error="countsError"
              :loading="countsLoading"
              @retry="selectedId && loadCounts(selectedId)"
            />
            <NodePodChart
              :data="nodePods"
              :error="nodePodsError"
              :loading="nodePodsLoading"
              @retry="selectedId && loadNodePods(selectedId)"
            />
          </div>
          <div class="grid-col-right">
            <AbnormalWorkloadList
              :error="abnormalError"
              :items="abnormalItems"
              :loading="abnormalLoading"
              :truncated="abnormalTruncated"
              @navigate="goDetail"
            />
            <RecentEvents
              :error="eventsError"
              :items="eventItems"
              :loading="eventsLoading"
              @navigate="goDetail"
            />
          </div>
        </div>
      </template>
    </div>
  </Page>
</template>
