<script setup lang="ts">
import type { CacheItem } from './helpers';

/**
 * KuBuddy 首页 / 集群总览（对齐原版 KuBuddy v4.3.3.0 的 home/index）。
 *
 * 原版结构（assets/js/index-BXK9-szx.js）：
 *
 *   div.home-dashboard
 *     ├ div.cluster-cards        （有可访问集群时）/ div.empty-state（el-empty）
 *     └ div.dashboard-grid       （选中集群后）
 *         ├ div.grid-col-left    资源对象计数图 + 节点 Pod 分布图
 *         └ div.grid-col-right   异常工作负载 + 最近事件
 *
 * 取数（全部走后端缓存接口，与原版同源）：
 *   · select-cluster      → 集群清单（名称 / 版本）
 *   · cache-status       → 7 类资源 × 每集群 healthStatus ⇒ 聚合出健康徽标
 *   · cache-data-count   → 资源对象计数（一次取全，替代逐类型查列表）
 *   · pod-count-on-nodes → 节点 Pod 分布
 *   · cluster-cache      → 6 类负载的异常工作负载 + 最近事件
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { Page } from '@kubuddy/common-ui';

import {
  getCacheDataCount,
  getCacheStatus,
  getPodCountOnNodes,
  listClusterCache,
  selectCluster,
} from '#/api/core/cluster';
import { useMenuStore } from '#/store/menu';

import AbnormalWorkloadList from './components/AbnormalWorkloadList.vue';
import ClusterCard from './components/ClusterCard.vue';
import NodePodChart from './components/NodePodChart.vue';
import RecentEvents from './components/RecentEvents.vue';
import ResourceCountChart from './components/ResourceCountChart.vue';
import SyncFailureCard from './components/SyncFailureCard.vue';
import { HEALTH_STATUS, HOME_TEXT } from './constants';

defineOptions({ name: 'KubuddyHome' });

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

interface ClusterBrief {
  id: string;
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

const router = useRouter();
const menuStore = useMenuStore();

const clusters = ref<ClusterBrief[]>([]);
/** clusterId → 'error' | 'ready' | 'unknown' */
const healthStatus = ref<Record<string, string>>({});
const selectedId = ref('');
/** 当前选中集群名（同步失败卡片里的重启同步按钮要用）。 */
const selectedClusterName = computed(
  () => clusters.value.find((c) => c.id === selectedId.value)?.name ?? '',
);

const counts = ref<CountItem[] | null>(null);
const countsLoading = ref(false);
const nodePods = ref<NodePodItem[] | null>(null);
const nodePodsLoading = ref(false);
const abnormalItems = ref<CacheItem[]>([]);
const abnormalLoading = ref(false);
const abnormalError = ref(false);
const abnormalTruncated = ref(false);
const eventItems = ref<CacheItem[]>([]);
const eventsLoading = ref(false);
const eventsError = ref(false);

/**
 * 可访问集群。
 *
 * 原版口径：授权规则里 scopeType ∈ {cluster, namespace} 且 scopeCluster 为 '*'
 * 或命中该集群 id；scopeType='kuboard' 的规则不算集群授权。
 */
const accessibleClusters = computed(() => {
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
  return clusters.value.filter((c) => wildcard || allowed.has(c.id));
});

/** 集群清单（select-cluster：id / name / version）。 */
async function loadClusters() {
  try {
    const res = await selectCluster();
    clusters.value = Array.isArray(res)
      ? res.map((c: any) => ({
          id: c?.id ?? c?.uid ?? '',
          name: c?.name ?? '',
          version: c?.version ?? '',
        }))
      : [];
  } catch {
    clusters.value = [];
  }
}

/**
 * 集群健康状态：对 7 类资源并行取 cache-status，按 clusterId 聚合。
 * 含 error ⇒ error；全 ready ⇒ ready；否则 unknown。
 */
async function loadHealthStatus() {
  const settled = await Promise.allSettled(
    HEALTH_RESOURCES.map((r) => getCacheStatus(r)),
  );
  const byCluster = new Map<string, string[]>();
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue;
    for (const it of s.value?.items ?? []) {
      if (!it?.clusterId || !it?.healthStatus) continue;
      const list = byCluster.get(it.clusterId) ?? [];
      list.push(it.healthStatus);
      byCluster.set(it.clusterId, list);
    }
  }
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
  counts.value = null;
  try {
    const res = await getCacheDataCount({ clusterId });
    counts.value = Array.isArray(res) ? res : [];
  } catch {
    counts.value = null;
  } finally {
    countsLoading.value = false;
  }
}

/** 节点 Pod 分布。 */
async function loadNodePods(clusterId: string) {
  nodePodsLoading.value = true;
  nodePods.value = null;
  try {
    const res = await getPodCountOnNodes({ clusterId });
    nodePods.value = Array.isArray(res) ? res : [];
  } catch {
    nodePods.value = null;
  } finally {
    nodePodsLoading.value = false;
  }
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
    // 全部失败才报「该模块数据加载失败」（原版 Promise.allSettled 语义）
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

async function loadAll(clusterId: string) {
  await Promise.allSettled([
    loadCounts(clusterId),
    loadNodePods(clusterId),
    loadAbnormal(clusterId),
    loadEvents(clusterId),
  ]);
}

/**
 * 行点击跳对象详情页。
 *
 * ⚠️ 对齐原版：原版先查路由表，**详情页路由不存在就不跳**
 *    ⇒ 这里用 router.resolve().matched 判存在性，
 *    避免跳到一个不存在的地址把用户带到 404。
 */
function goDetail(path: string) {
  const resolved = router.resolve(path);
  if (resolved.matched.length === 0) {
    console.warn(`[home] 详情页路由不存在，已忽略跳转: ${path}`);
    return;
  }
  router.push(path).catch(() => {
    /* 导航失败静默忽略 */
  });
}

// 选中集群变化 ⇒ 重新拉四个模块的数据（原版：watch selectedId → loadAll）。
//
// ⚠️ 去重：onMounted 装配集群后会和上面那个 watcher 同时命中同一个集群
//    （watcher 回调在微任务里跑，可能早于也可能晚于 onMounted 的续体），
//    不去重就会出现「拉两遍」⇒ 异常工作负载表先清空再回填（肉眼可见的闪烁）。
const loadedClusterId = ref('');
watch(selectedId, (id) => {
  if (!id) return;
  if (loadedClusterId.value === id) return;
  loadedClusterId.value = id;
  // 原版在切换集群时同时刷新健康徽标与四个模块的数据。
  void loadHealthStatus();
  void loadAll(id);
});

// 可访问集群就绪后自动选中第一个（原版口径）
watch(
  accessibleClusters,
  (list) => {
    const first = list[0];
    if (first && !selectedId.value) selectedId.value = first.id;
  },
  { immediate: true },
);

onMounted(async () => {
  await loadClusters();
  const first = accessibleClusters.value[0];
  if (!selectedId.value && first) {
    selectedId.value = first.id;
  }
  // 集群清单就绪 ⇒ 拉一次健康徽标（选中集群的数据由 selectedId 的 watch 负责）。
  void loadHealthStatus();
});
</script>

<template>
  <Page>
    <div class="home-dashboard">
      <div v-if="accessibleClusters.length > 0" class="cluster-cards">
        <ClusterCard
          v-for="c in accessibleClusters"
          :key="c.id"
          :cluster-id="c.id"
          :cluster-name="c.name"
          :cluster-version="c.version ?? ''"
          :health-status="healthStatus[c.id] || HEALTH_STATUS.unknown"
          :is-selected="c.id === selectedId"
          @select="selectedId = c.id"
        />
      </div>
      <div v-else class="empty-state">
        <el-empty :description="HOME_TEXT.noAccessibleClusters" />
      </div>

      <!-- 同步失败待办（上游 v4.3.7.1 新增：登录待办聚合卡片）。 -->
      <SyncFailureCard
        :cluster-id="selectedId"
        :cluster-name="selectedClusterName"
      />

      <div v-if="selectedId" class="dashboard-grid">
        <div class="grid-col-left">
          <ResourceCountChart :data="counts" :loading="countsLoading" />
          <NodePodChart :data="nodePods" :loading="nodePodsLoading" />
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
    </div>
  </Page>
</template>

<style scoped>
.home-dashboard {
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: 100%;
  padding: 16px;
  overflow-y: auto;
}

.cluster-cards {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 300px;
  padding: 32px;
  background-color: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.grid-col-left,
.grid-col-right {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

@media (max-width: 1200px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }
}
</style>
