<script setup lang="ts">
/**
 * 节点汇总条（对齐上游 v4.3.7.1 的 NodePoolView 头部 KPI 区）。
 *
 * 数据源：
 *   ① GET .../cluster-cache/node-summary（clusterId 必填，includeNodes 默认 false
 *      ⇒ 只要汇总，不要节点明细，省流量）；
 *   ② GET .../cluster-cache/request-on-nodes（逐节点已分配 requests 之和）。
 *      上游 NodePoolView-BxEBqzC6.js 在同一个 Promise.all 里取这两份
 *      （`Promise.all([te(cluster), oe(cluster)])`），本组件照做 ⇒ 两个 KPI
 *      不会出现「一个已更新、一个还是旧值」的错位。
 *
 * ⚠️ cached=false 表示该集群的**缓存还没就绪**（不是 0 台节点）
 *    ⇒ 这里显式提示，避免把「没数据」误读成「集群没有节点」。
 */
import { computed, ref, watch } from 'vue';

import { getNodeSummary, getPodCountOnNodes } from '#/api/core/cluster';
import { requestOnNodes } from '#/api/core/cluster-cache-ext';
import { metricsServerNodes } from '#/api/core/metrics';

import { parseQuantity } from '../quantity';
import KbCapacityIndicator from './KbCapacityIndicator.vue';

defineOptions({ name: 'NodeSummaryBar' });

const props = defineProps<{
  /** 集群 uid。 */
  clusterId: string;
}>();

const loading = ref(false);
const errorText = ref('');
const cached = ref(false);
const nodePoolGroupName = ref('');
const totals = ref({
  allocatableCpuMilli: 0,
  allocatableMemoryByte: 0,
  allocatablePods: 0,
  cordonedCount: 0,
  nodeCount: 0,
  readyCount: 0,
});

/**
 * 逐节点 requests 之和（request-on-nodes 的聚合）。
 *
 * 上游把它与 metrics-server 的**实际用量**放在同一张节点卡片里；
 * 复刻端汇总条只取 requests（用量在监控面板里有专门的曲线）。
 */
const requests = ref({
  cpuRequestMilli: 0,
  memoryRequestByte: 0,
  podCount: 0,
});
/** requests 是否取到（失败时不显示，避免把「没取到」显示成 0）。 */
const requestsReady = ref(false);

/**
 * 集群实际用量（metrics-server 的节点用量 + 节点上的容器组数）。
 *
 * 原版节点页在表格上方给三条**占用进度条**（CPU / 内存 / 容器组），
 * 数据 = 实际用量 ÷ 可分配量（活体实测：CPU12.5% [3.495/28]、内存47.1% [25.6/54.4]、
 * 容器组24% [185/770]）⇒ 这里照同一口径取数与换算。
 */
const usage = ref({ cpuCores: 0, memoryBytes: 0, pods: 0 });
/** 用量是否取到（metrics-server 缺失时整条不显示，不把「没数据」显示成 0%）。 */
const usageReady = ref(false);

async function loadUsage(clusterId: string) {
  usageReady.value = false;
  try {
    const [metrics, podCounts] = await Promise.all([
      metricsServerNodes(clusterId),
      getPodCountOnNodes({ clusterId }),
    ]);
    const items = metrics?.response?.items ?? [];
    let cpuCores = 0;
    let memoryBytes = 0;
    for (const item of items) {
      cpuCores += parseQuantity(item?.usage?.cpu);
      memoryBytes += parseQuantity(item?.usage?.memory);
    }
    let pods = 0;
    for (const item of Array.isArray(podCounts) ? podCounts : []) {
      pods += Number(item?.count ?? 0);
    }
    usage.value = { cpuCores, memoryBytes, pods };
    usageReady.value = true;
  } catch {
    usage.value = { cpuCores: 0, memoryBytes: 0, pods: 0 };
  }
}

/** 集群缓存是否就绪。 */
const cacheReady = computed(() => cached.value && !errorText.value);

/** 可分配 CPU（milli ⇒ 核，保留两位）。 */
const cpuText = computed(() =>
  (totals.value.allocatableCpuMilli / 1000).toFixed(2),
);

/** 可分配内存（字节 ⇒ GiB，保留两位）。 */
const memoryText = computed(() =>
  (totals.value.allocatableMemoryByte / 1024 ** 3).toFixed(2),
);

/** 已分配 CPU（milli ⇒ 核，保留两位）。 */
const cpuRequestText = computed(() =>
  (requests.value.cpuRequestMilli / 1000).toFixed(2),
);

/** 已分配内存（字节 ⇒ GiB，保留两位）。 */
const memoryRequestText = computed(() =>
  (requests.value.memoryRequestByte / 1024 ** 3).toFixed(2),
);

/** CPU 已分配占比（对可分配值；不可分配时给 null 不显示）。 */
const cpuRequestPercent = computed<null | number>(() =>
  totals.value.allocatableCpuMilli > 0
    ? Math.round(
        (requests.value.cpuRequestMilli / totals.value.allocatableCpuMilli) *
          100,
      )
    : null,
);

/** 内存已分配占比。 */
const memoryRequestPercent = computed<null | number>(() =>
  totals.value.allocatableMemoryByte > 0
    ? Math.round(
        (requests.value.memoryRequestByte /
          totals.value.allocatableMemoryByte) *
          100,
      )
    : null,
);

/**
 * 取逐节点 requests（对齐上游 NodePoolView 的 oe()：失败即视为没有，
 * 不把异常当 0 —— 所以单独一个 ready 标志）。
 */
async function loadRequests(clusterId: string) {
  requestsReady.value = false;
  try {
    const list = await requestOnNodes({ clusterId });
    let cpu = 0;
    let memory = 0;
    let pods = 0;
    for (const item of Array.isArray(list) ? list : []) {
      cpu += Number(item?.cpuRequestMilli ?? 0);
      memory += Number(item?.memoryRequestByte ?? 0);
      pods += Number(item?.podCount ?? 0);
    }
    requests.value = {
      cpuRequestMilli: cpu,
      memoryRequestByte: memory,
      podCount: pods,
    };
    requestsReady.value = true;
  } catch {
    requests.value = { cpuRequestMilli: 0, memoryRequestByte: 0, podCount: 0 };
  }
}

/** 拉一次汇总（node-summary + request-on-nodes 并发，上游同款）。 */
async function load() {
  if (!props.clusterId) return;
  loading.value = true;
  errorText.value = '';
  try {
    const [res] = await Promise.all([
      getNodeSummary({ clusterId: props.clusterId }),
      loadRequests(props.clusterId),
      loadUsage(props.clusterId),
    ]);
    cached.value = res?.cached ?? false;
    nodePoolGroupName.value = res?.nodePoolGroupName ?? '';
    const s = res?.summary;
    totals.value = {
      allocatableCpuMilli: Number(s?.allocatableCpuMilli ?? 0),
      allocatableMemoryByte: Number(s?.allocatableMemoryByte ?? 0),
      allocatablePods: Number(s?.allocatablePods ?? 0),
      cordonedCount: Number(s?.cordonedCount ?? 0),
      nodeCount: Number(s?.nodeCount ?? 0),
      readyCount: Number(s?.readyCount ?? 0),
    };
  } catch (error: any) {
    errorText.value = error?.message ?? String(error);
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.clusterId,
  () => {
    load();
  },
  { immediate: true },
);
</script>

<template>
  <div v-loading="loading" class="node-summary">
    <template v-if="errorText">
      <span class="node-summary__hint">节点汇总读取失败：{{ errorText }}</span>
    </template>
    <template v-else-if="!cacheReady">
      <span class="node-summary__hint"
        >集群缓存尚未就绪，节点汇总暂不可用。</span
      >
    </template>
    <template v-else>
      <span class="node-summary__item">
        <span class="node-summary__label">节点</span>
        <span class="node-summary__value">{{ totals.nodeCount }}</span>
      </span>
      <span class="node-summary__item">
        <span class="node-summary__label">就绪</span>
        <span class="node-summary__value">{{ totals.readyCount }}</span>
      </span>
      <span class="node-summary__item">
        <span class="node-summary__label">已封禁</span>
        <span class="node-summary__value">{{ totals.cordonedCount }}</span>
      </span>
      <span class="node-summary__item">
        <span class="node-summary__label">可分配 CPU</span>
        <span class="node-summary__value">{{ cpuText }} 核</span>
      </span>
      <span class="node-summary__item">
        <span class="node-summary__label">可分配内存</span>
        <span class="node-summary__value">{{ memoryText }} GiB</span>
      </span>
      <span class="node-summary__item">
        <span class="node-summary__label">可分配 Pods</span>
        <span class="node-summary__value">{{ totals.allocatablePods }}</span>
      </span>
      <template v-if="requestsReady">
        <span class="node-summary__item">
          <span class="node-summary__label">CPU 请求</span>
          <span class="node-summary__value">{{ cpuRequestText }} 核</span>
          <span v-if="cpuRequestPercent !== null" class="node-summary__ratio">
            {{ cpuRequestPercent }}%
          </span>
        </span>
        <span class="node-summary__item">
          <span class="node-summary__label">内存请求</span>
          <span class="node-summary__value">{{ memoryRequestText }} GiB</span>
          <span
            v-if="memoryRequestPercent !== null"
            class="node-summary__ratio"
          >
            {{ memoryRequestPercent }}%
          </span>
        </span>
        <span class="node-summary__item">
          <span class="node-summary__label">已调度 Pods</span>
          <span class="node-summary__value">{{ requests.podCount }}</span>
        </span>
      </template>
      <!--
        紧凑资源占用（原版节点页表格上方的三条进度条；口径 = 实际用量 ÷ 可分配量）。
      -->
      <template v-if="usageReady">
        <div class="node-summary__capacity">
          <KbCapacityIndicator
            label="CPU"
            :precision="1000"
            :total="totals.allocatableCpuMilli / 1000"
            :usage="usage.cpuCores"
          />
          <KbCapacityIndicator
            label="内存"
            :precision="10"
            :total="totals.allocatableMemoryByte / 1024 ** 3"
            :usage="usage.memoryBytes / 1024 ** 3"
          />
          <KbCapacityIndicator
            label="容器组"
            :precision="1"
            :total="totals.allocatablePods"
            :usage="usage.pods"
          />
        </div>
      </template>
      <span v-if="nodePoolGroupName" class="node-summary__pool">
        节点池：{{ nodePoolGroupName }}
      </span>
    </template>
  </div>
</template>

<style scoped>
.node-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
  padding: 8px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
}

.node-summary__capacity {
  display: flex;
  gap: 12px;
  align-items: center;
  flex: 1 1 420px;
  min-width: 320px;
}

.node-summary__item {
  display: inline-flex;
  gap: 6px;
  align-items: baseline;
  font-size: 13px;
}

.node-summary__label {
  color: var(--el-text-color-secondary);
}

.node-summary__value {
  font-weight: 600;
}

.node-summary__ratio {
  padding: 0 4px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: 3px;
}

.node-summary__pool,
.node-summary__hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
