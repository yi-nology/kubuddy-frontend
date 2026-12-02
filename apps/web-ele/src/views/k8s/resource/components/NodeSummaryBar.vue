<script setup lang="ts">
/**
 * 节点汇总条（对齐上游 v4.3.7.1 的 NodePoolView 头部 KPI 区）。
 *
 * 数据源：GET .../cluster-cache/node-summary（clusterId 必填，
 * includeNodes 默认 false ⇒ 只要汇总，不要节点明细，省流量）。
 *
 * ⚠️ cached=false 表示该集群的**缓存还没就绪**（不是 0 台节点）
 *    ⇒ 这里显式提示，避免把「没数据」误读成「集群没有节点」。
 */
import { computed, ref, watch } from 'vue';

import { getNodeSummary } from '#/api/core/cluster';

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

/** 拉一次汇总。 */
async function load() {
  if (!props.clusterId) return;
  loading.value = true;
  errorText.value = '';
  try {
    const res = await getNodeSummary({ clusterId: props.clusterId });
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

.node-summary__pool,
.node-summary__hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
