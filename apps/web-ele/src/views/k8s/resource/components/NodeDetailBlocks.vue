<script setup lang="ts">
/**
 * 节点详情页的五个块（对齐原版 30895 实测 DOM，2026-12-18）。
 *
 *   1. 头部状态条：已就绪 / 可调度 + 操作系统镜像 / 内核 / 容器引擎 / 体系结构；
 *   2. 「节点状态」卡：条件标签 + 异常详情 + 「全部条件 (N)」；
 *   3. 「标签与污点」卡；
 *   4. 「资源与指标」卡：三条容量条 + 六个圆形指标；
 *   5. 「容器组 CIDR & 内网 IP」卡。
 */
import { computed, ref } from 'vue';

import { formatRelativeTime } from '#/utils/diagnostics-format';

import {
  nodeCapacity,
  nodeConditions,
  nodeInfoItems,
  nodeNetworkRows,
  nodeReady,
  nodeSchedulable,
} from '../nodeDetail';

defineOptions({ name: 'NodeDetailBlocks' });

const props = defineProps<{
  /** 节点对象（api/v1/nodes 的响应）。 */
  node: any;
  /** 只渲染某一段：strip 头部状态条 / status 节点状态卡 / rest 其余三卡。 */
  only?: 'rest' | 'status' | 'strip';
  /** 该节点上的容器组数（来自 cluster-cache/pod-count-on-nodes）。 */
  podCount?: null | number;
  /** 该节点上的容器组（用于汇总请求 / 限制）。 */
  pods?: any[];
  /** metrics-server 的节点用量（取不到时为 null）。 */
  usage?: null | { cpuCores: number; memoryBytes: number };
}>();

const ready = computed(() => nodeReady(props.node));
const schedulable = computed(() => nodeSchedulable(props.node));
const infoItems = computed(() => nodeInfoItems(props.node));
const conds = computed(() => nodeConditions(props.node));
const abnormal = computed(() => conds.value.filter((c) => c.abnormal));
const showAll = ref(false);

const cap = computed(() =>
  nodeCapacity(
    props.node,
    {
      cpuUsage: props.usage ? props.usage.cpuCores : null,
      memUsage: props.usage ? props.usage.memoryBytes : null,
    },
    props.pods ?? [],
    props.podCount ?? null,
  ),
);

const labels = computed<{ key: string; value: string }[]>(() => {
  const raw = props.node?.metadata?.labels ?? {};
  return Object.keys(raw)
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => ({ key, value: String(raw[key] ?? '') }));
});

const taints = computed<any[]>(() => props.node?.spec?.taints ?? []);

/** 节点角色标签（node-role.kubernetes.io/<role> ⇒ <role>，原版页头 control-plane / etcd / master）。 */
const roles = computed<string[]>(() => {
  const raw: Record<string, string> = props.node?.metadata?.labels ?? {};
  return Object.keys(raw)
    .filter((k) => k.startsWith('node-role.kubernetes.io/'))
    .map((k) => k.slice('node-role.kubernetes.io/'.length))
    .filter(Boolean)
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
});

const netRows = computed(() => nodeNetworkRows(props.node));

/** 相对时间（原版 kb-time__ 标签）。 */
function rel(iso: string): string {
  return formatRelativeTime(iso) || '-';
}
</script>

<template>
  <div class="node-detail">
    <!-- 1. 头部状态条 -->
    <section v-if="!only || only === 'strip'" class="node-strip">
      <el-tag v-if="ready" effect="dark" type="success">已就绪</el-tag>
      <el-tag v-else effect="dark" type="danger">未就绪</el-tag>
      <el-tag v-if="schedulable" effect="dark" type="success">可调度</el-tag>
      <el-tag v-else effect="dark" type="warning">已封禁</el-tag>
      <el-tag v-for="role in roles" :key="role" effect="plain">
        {{ role }}
      </el-tag>
      <div class="node-strip__meta">
        <span v-for="it in infoItems" :key="it.label" class="node-strip__item">
          <span class="node-strip__label">{{ it.label }}</span>
          <span class="node-strip__value text-mono">{{ it.value }}</span>
        </span>
      </div>
    </section>

    <!-- 2. 节点状态 -->
    <section v-if="!only || only === 'status'" class="card node-card">
      <div class="kb-title">节点状态</div>
      <div class="node-conditions">
        <div class="condition-summary">
          <el-tag
            v-for="c in conds"
            :key="c.type"
            :effect="c.variant"
            :title="c.detail"
            class="condition-tag"
            :type="c.tone"
          >
            {{ c.label }}
          </el-tag>
        </div>

        <div v-if="abnormal.length > 0" class="condition-abnormal">
          <div class="condition-abnormal-title">异常详情</div>
          <div
            v-for="c in abnormal"
            :key="c.type"
            class="condition-abnormal-item"
          >
            <el-tag class="condition-tag" effect="plain" type="warning">
              {{ c.type }}
            </el-tag>
            <span class="condition-reason text-mono">{{ c.reason }}</span>
            <span class="condition-message">{{ c.detail }}</span>
            <span class="condition-time">{{ rel(c.time) }}</span>
          </div>
        </div>

        <el-button text class="condition-toggle" @click="showAll = !showAll">
          全部条件
          <span class="condition-toggle-count">({{ conds.length }})</span>
        </el-button>

        <el-table v-if="showAll" :data="conds" border size="small" class="mt-2">
          <el-table-column label="类型" prop="type" width="180" />
          <el-table-column label="状态" prop="status" width="90" />
          <el-table-column label="原因" prop="reason" width="200" />
          <el-table-column label="信息" prop="detail" />
        </el-table>
      </div>
    </section>

    <!-- 3. 标签与污点 -->
    <section v-if="!only || only === 'rest'" class="card node-labels-taints">
      <div class="node-labels-taints__head">
        <div class="kb-title">标签与污点</div>
      </div>
      <div class="node-labels-taints__row">
        <div class="node-labels-taints__label">标签</div>
        <div class="node-labels-taints__value">
          <span v-if="labels.length === 0" class="node-labels-taints__empty">
            无
          </span>
          <div v-else class="flx-align-left">
            <div v-for="kv in labels" :key="kv.key" class="kb-key-value sle">
              <span class="kb-key-value--key text-mono">{{ kv.key }}</span>
              <span class="kb-key-value--value text-mono">{{ kv.value }}</span>
            </div>
          </div>
        </div>
      </div>
      <div class="node-labels-taints__row">
        <div class="node-labels-taints__label">污点</div>
        <div class="node-labels-taints__value">
          <span v-if="taints.length === 0" class="node-labels-taints__empty">
            无
          </span>
          <div v-else class="flx-align-left">
            <div
              v-for="(t, index) in taints"
              :key="index"
              class="kb-key-value sle"
            >
              <span class="kb-key-value--key text-mono">{{ t.key }}</span>
              <span class="kb-key-value--value text-mono">
                {{ t.value ?? '' }} : {{ t.effect }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 4. 资源与指标 -->
    <section v-if="!only || only === 'rest'" class="card node-metrics">
      <div class="kb-title">资源与指标</div>
      <div class="node-metrics__hint">
        <span>
          实际占用来自 metrics-server（约 10 秒采样窗口）；请求 /
          限制是该节点上活跃容器组有效声明值的汇总（init
          容器取最大值、不与主容器累加），两者不是同一口径，不可直接比较。
        </span>
      </div>
      <div class="capacity-list">
        <div v-for="it in cap.items" :key="it.label" class="capacity-item">
          <div class="capacity-item__head">
            <span class="capacity-item__label">{{ it.label }}</span>
            <span class="capacity-item__value text-mono">
              <template v-if="it.label === '容器组数量' && it.bar">
                当前 {{ it.used }}
                <span class="capacity-item__divider">/</span>
              </template>
              <template v-else-if="it.used !== ''">
                实际占用 {{ it.used }}
                <span class="capacity-item__divider">/</span>
              </template>
              可分配 {{ it.allocatable }}
              <span class="capacity-item__divider">/</span>
              总量 {{ it.total }}
            </span>
          </div>
          <el-progress
            v-if="it.bar"
            class="capacity-item__bar"
            :percentage="it.percent"
            :show-text="false"
            :stroke-width="6"
          />
        </div>
      </div>

      <div class="metrics-grid">
        <div v-for="c in cap.circles" :key="c.label" class="computing-metrics">
          <el-progress
            :format="(p: number) => `${Math.round(p * 10) / 10}%`"
            :percentage="c.percent"
            :stroke-width="4"
            type="circle"
            :width="50"
          />
          <div class="info nowrap">
            <span class="title">{{ c.label }}</span>
            <br />
            <span class="usage">{{ c.usage }}</span>
            <span class="total">/{{ c.total }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 5. 容器组 CIDR & 内网 IP -->
    <section v-if="!only || only === 'rest'" class="card node-cidr">
      <div class="kb-title">容器组 CIDR &amp; 内网 IP</div>
      <el-descriptions :column="3" border size="small">
        <el-descriptions-item
          v-for="row in netRows"
          :key="row.label"
          :label="row.label"
        >
          <span class="text-mono">{{ row.value }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </section>
  </div>
</template>

<style scoped>
.node-detail {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.node-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 10px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.node-strip__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-left: 12px;
}

.node-strip__item {
  display: inline-flex;
  gap: 6px;
  font-size: 13px;
}

.node-strip__label {
  color: var(--el-text-color-secondary);
}

.node-card,
.node-labels-taints,
.node-metrics,
.node-cidr {
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.kb-title {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
}

.condition-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.condition-abnormal {
  margin-top: 10px;
}

.condition-abnormal-title {
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.condition-abnormal-item {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-size: 13px;
}

.condition-reason {
  color: var(--el-text-color-regular);
}

.condition-message {
  flex: 1;
  color: var(--el-text-color-secondary);
}

.condition-time {
  color: var(--el-text-color-secondary);
}

.condition-toggle {
  margin-top: 8px;
}

.condition-toggle-count {
  margin-left: 2px;
  color: var(--el-text-color-secondary);
}

.node-labels-taints__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.node-labels-taints__row {
  display: flex;
  gap: 12px;
  padding: 6px 0;
}

.node-labels-taints__label {
  flex: 0 0 48px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.node-labels-taints__value {
  flex: 1;
  font-size: 13px;
}

.node-labels-taints__empty {
  color: var(--el-text-color-secondary);
}

.flx-align-left {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.kb-key-value {
  display: inline-flex;
  gap: 4px;
  padding: 0 6px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 3px;
}

.kb-key-value--key {
  color: var(--el-text-color-secondary);
}

.node-metrics__hint {
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.capacity-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
}

.capacity-item__head {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
}

.capacity-item__label {
  font-weight: 600;
}

.capacity-item__divider {
  margin: 0 4px;
  color: var(--el-text-color-placeholder);
}

.capacity-item__bar {
  margin-top: 4px;
}

.metrics-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
}

.computing-metrics {
  display: flex;
  gap: 8px;
  align-items: center;
}

.info {
  font-size: 12px;
  line-height: 1.5;
}

.info .title {
  color: var(--el-text-color-secondary);
}

.info .usage {
  font-weight: 600;
}

.info .total {
  color: var(--el-text-color-secondary);
}
</style>
