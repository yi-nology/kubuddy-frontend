<script setup lang="ts">
/**
 * 节点页的**资源占用条**（对齐活体原版 Java Kuboard v4.3.7.1 的节点列表页）。
 *
 * 原版形态（20 环境实测）：表格正上方三条 el-progress —— CPU / 内存 / 容器组，
 * 可见文本「CPU13.2%」「内存44.9%」「容器组25.3%」，明细在 title 里
 * （见 KbCapacityIndicator.vue，规格取自原版 Indicator.vue）。
 *
 * 数据口径：
 *   · 实际用量 = metrics-server/nodes（CPU/内存）+ pod-count-on-nodes（容器组数）；
 *   · 可分配量 = node-summary（allocatableCpuMilli / allocatableMemoryByte / allocatablePods）。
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
  /** 集群 uid。 */
  clusterId: string;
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

/** 拉一次：可分配量 + 实际用量。 */
async function load() {
  if (!props.clusterId) return;
  try {
    const [res] = await Promise.all([
      getNodeSummary({ clusterId: props.clusterId }),
      loadUsage(props.clusterId),
    ]);
    const s = res?.summary;
    totals.value = {
      allocatableCpuMilli: Number(s?.allocatableCpuMilli ?? 0),
      allocatableMemoryByte: Number(s?.allocatableMemoryByte ?? 0),
      allocatablePods: Number(s?.allocatablePods ?? 0),
    };
  } catch {
    totals.value = {
      allocatableCpuMilli: 0,
      allocatableMemoryByte: 0,
      allocatablePods: 0,
    };
  }
}

watch(
  () => props.clusterId,
  () => {
    load();
  },
  { immediate: true },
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
    />
    <KbCapacityIndicator
      label="内存"
      :precision="10"
      :total="memoryTotal"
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

<style scoped>
.node-capacity-strip {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 4px 0 8px;
}
</style>
