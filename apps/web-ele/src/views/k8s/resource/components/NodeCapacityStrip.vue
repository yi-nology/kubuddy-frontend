<script setup lang="ts">
/**
 * 节点页的**资源占用条**（对齐活体原版 Java Kuboard v4.3.7.2 的节点列表页）。
 *
 * 原版形态（20 环境活体 DOM，2026-12-11）：**表头工具条左侧区**里
 * `.header-button-lf > .kb-table-info-group > .node-list-indicators`（三条 el-progress
 * —— CPU / 内存 / 容器组，可见文本「CPU0%」「内存0%」「容器组24.4%」，明细在 title 里
 * 「CPU 0% [0/28]」，见 KbCapacityIndicator.vue，规格取自原版 Indicator.vue），
 * 指示条之后跟一段文本「**全集群口径**」。
 *
 * 数据口径（**全集群汇总**，不是单集群）：
 *   · 实际用量 = metrics-server/nodes（CPU/内存）+ pod-count-on-nodes（容器组数）；
 *   · 可分配量 = node-summary（allocatableCpuMilli / allocatableMemoryByte / allocatablePods）；
 *   · 多集群时逐集群取数后相加（与原版「全集群口径」一致）。
 *
 * ⚠️ 此前这个组件还带一整块「节点 / 就绪 / 已封禁 / 可分配 CPU / 可分配内存 /
 *    可分配 Pods / CPU 请求 / 内存请求 / 已调度 Pods」的汇总面板 —— **原版没有**
 *    （原版节点页只有这三条占用条），已于 2026-12-10 按对齐要求删除。
 */
import { computed, ref, watch } from 'vue';

import { getNodeSummary, getPodCountOnNodes } from '#/api/core/cluster';
import { metricsServerNodes } from '#/api/core/metrics';

import { parseQuantity } from '../quantity';
import KbCapacityIndicator from './KbCapacityIndicator.vue';
defineOptions({ name: 'NodeCapacityStrip' });

const props = defineProps<{
  /** 参与汇总的集群 uid 列表（**全集群口径**）。 */
  clusterIds: string[];
}>();

/** 可分配量（node-summary）。 */
const totals = ref({
  allocatableCpuMilli: 0,
  allocatableMemoryByte: 0,
  allocatablePods: 0,
});

/**
 * 集群实际用量（metrics-server 的节点用量 + 节点上的容器组数）。
 *
 * 原版节点页在表格上方给三条**占用进度条**（CPU / 内存 / 容器组），
 * 数据 = 实际用量 ÷ 可分配量（活体实测：CPU13.2% [3.705/28]、内存44.9% [24.4/54.4]、
 * 容器组25.3% [195/770]）⇒ 这里照同一口径取数与换算。
 */
const usage = ref({ cpuCores: 0, memoryBytes: 0, pods: 0 });
/** 用量是否取到（metrics-server 缺失时整条不显示，不把「没数据」显示成 0%）。 */
const usageReady = ref(false);

async function loadUsage(clusterId: string) {
  const [metrics, podCounts] = await Promise.all([
    metricsServerNodes(clusterId).catch(() => null),
    getPodCountOnNodes({ clusterId }).catch(() => []),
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
  return { cpuCores, memoryBytes, pods };
}

/**
 * 拉一次：可分配量 + 实际用量，**按全集群口径汇总**（原版节点页汇总条标着「全集群口径」：
 * 20 环境活体 DOM = .kb-table-info-group > .node-list-indicators + 文本「全集群口径」）。
 */
async function load() {
  const ids = (props.clusterIds ?? []).filter(Boolean);
  if (ids.length === 0) return;
  usageReady.value = false;
  const perCluster = await Promise.all(
    ids.map(async (cid) => {
      const [res, usage] = await Promise.all([
        getNodeSummary({ clusterId: cid }).catch(() => null),
        loadUsage(cid),
      ]);
      const s = res?.summary;
      return {
        allocatableCpuMilli: Number(s?.allocatableCpuMilli ?? 0),
        allocatableMemoryByte: Number(s?.allocatableMemoryByte ?? 0),
        allocatablePods: Number(s?.allocatablePods ?? 0),
        ...usage,
      };
    }),
  );
  const sum = {
    allocatableCpuMilli: 0,
    allocatableMemoryByte: 0,
    allocatablePods: 0,
    cpuCores: 0,
    memoryBytes: 0,
    pods: 0,
  };
  for (const c of perCluster) {
    sum.allocatableCpuMilli += c.allocatableCpuMilli;
    sum.allocatableMemoryByte += c.allocatableMemoryByte;
    sum.allocatablePods += c.allocatablePods;
    sum.cpuCores += c.cpuCores;
    sum.memoryBytes += c.memoryBytes;
    sum.pods += c.pods;
  }
  totals.value = {
    allocatableCpuMilli: sum.allocatableCpuMilli,
    allocatableMemoryByte: sum.allocatableMemoryByte,
    allocatablePods: sum.allocatablePods,
  };
  usage.value = {
    cpuCores: sum.cpuCores,
    memoryBytes: sum.memoryBytes,
    pods: sum.pods,
  };
  usageReady.value = true;
}

watch(
  () => props.clusterIds,
  () => {
    load();
  },
  { immediate: true, deep: true },
);

/** 可分配 CPU（核）。 */
const cpuTotal = computed(() => totals.value.allocatableCpuMilli / 1000);
/** 可分配内存（GiB）。 */
const memoryTotal = computed(
  () => totals.value.allocatableMemoryByte / 1024 ** 3,
);
</script>

<template>
  <!--
    原版节点页在表格上方给三条占用进度条，没有别的汇总面板。
    容器不加边框/底色（与原版一致：三条 el-progress 直接躺在表格上方）。
  -->
  <div v-if="usageReady" class="node-capacity-strip">
    <KbCapacityIndicator
      label="CPU"
      :precision="1000"
      :total="cpuTotal"
      :usage="usage.cpuCores"
      width="110px"
    />
    <KbCapacityIndicator
      label="内存"
      :precision="10"
      :total="memoryTotal"
      :usage="usage.memoryBytes / 1024 ** 3"
      width="110px"
    />
    <KbCapacityIndicator
      label="容器组"
      :precision="1"
      :total="totals.allocatablePods"
      :usage="usage.pods"
      width="110px"
    />
    <!-- 原版同处的口径标注（活体 DOM：.kb-table-info-group 内，指示条之后） -->
    <span class="node-capacity-scope">全集群口径</span>
  </div>
</template>

<style scoped>
.node-capacity-strip {
  box-sizing: border-box;
  display: flex;
  gap: 5px;
  align-items: center;
  width: 100%;
  height: 36px;
  padding: 12px 0 0;
}

.node-capacity-strip:deep(.kb-capacity) {
  flex: none;
  width: 110px;
}

.node-capacity-scope {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  margin-left: 7px;
  font-size: 12px;
  color: var(--el-color-success);
  white-space: nowrap;
  background-color: var(--el-color-success-light-9);
  border: 1px solid var(--el-color-success-light-7);
  border-radius: 4px;
}
</style>
