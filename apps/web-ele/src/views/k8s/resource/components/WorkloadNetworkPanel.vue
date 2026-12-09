<script setup lang="ts">
/**
 * 工作负载「网络」页签面板（原版 KbNetworkPanel 的等价实现）。
 *
 * 原版真相源：kuboard v4.3.7.1 的 `KbNetworkPanel-DQm4YQ-2.js`
 * ＋ `networkRelations-Dd_Y-wb-.js`（关系推断，本仓 `workloadRelations.ts` 逐字移植）
 * ＋ 中文文案取自 `zh-CZTdV5BE.js`。
 *
 * 原版面板结构：
 *   标题「网络」＋ 徽标（N 个 Service / N 个 Ingress / N 项异常）＋ 刷新
 *   → 列表：每个 Service 一条（名称 / 类型·集群 IP / 端口 / 后端就绪 / Ingress 入口）
 *   → 空态：没有 Service 选中该工作负载。
 *
 * ⚠️ 本仓与原版的差异（已知，记档）：
 *   原版还有「添加 Ingress」「创建 Service」等写操作入口，本仓只做**只读关系展示**，
 *   写操作仍走复刻既有的资源页表单（避免自造与原版不等价的交互）。
 */
import { computed } from 'vue';

import { buildNetworkServices } from '../workloadRelations';

const props = defineProps<{
  /** 该命名空间的 Endpoints 列表。 */
  endpoints: any[];
  /** 加载中。 */
  loading?: boolean;
  /** 该命名空间的 Service 列表。 */
  services: any[];
  /** 工作负载对象。 */
  workload: any;
}>();

const emit = defineEmits<{
  /** 点「在关系图中查看」。 */
  openRelation: [];
  /** 刷新。 */
  refresh: [];
}>();

/** Service 列表（按就绪状态排序）。 */
const rows = computed(() =>
  buildNetworkServices(props.workload, {
    endpoints: props.endpoints,
    services: props.services,
  }),
);

/** Service 数。 */
const serviceCount = computed(() => rows.value.length);

/** 异常数（就绪状态非 ready / partial 的）。 */
const warningCount = computed(
  () =>
    rows.value.filter(
      (r) => r.state === 'not-ready' || r.state === 'no-endpoints',
    ).length,
);

/** 就绪状态 → 中文文案（原版 state* 系列）。 */
function stateText(state: string): string {
  switch (state) {
    case 'no-endpoints': {
      return '未匹配到后端';
    }
    case 'not-ready': {
      return '后端未就绪';
    }
    case 'partial': {
      return '部分就绪';
    }
    case 'ready': {
      return '可用';
    }
    default: {
      return '就绪状态未知';
    }
  }
}

/** 就绪状态 → el-tag 的 type。 */
function stateType(state: string): 'danger' | 'info' | 'success' | 'warning' {
  switch (state) {
    case 'no-endpoints': {
      return 'warning';
    }
    case 'not-ready': {
      return 'danger';
    }
    case 'partial': {
      return 'warning';
    }
    case 'ready': {
      return 'success';
    }
    default: {
      return 'info';
    }
  }
}

/** 模板标签摘要（空态文案用）。 */
const labelSummary = computed(() => {
  const labels = props.workload?.spec?.template?.metadata?.labels ?? {};
  const keys = Object.keys(labels);
  if (keys.length === 0) return '未设置模板标签';
  return keys.map((k) => `${k}=${labels[k]}`).join(',');
});

/**
 * 空态文案。
 *
 * 放到 script 里而不是模板里：模板内的长模板字面量会被 eslint 与 oxfmt
 * 的两个格式化器改写成不同形态（互相打架，check 永远过不了）。
 */
const emptyDescription = computed(
  () => `该工作负载当前未被任何 Service 选中（${labelSummary.value}）`,
);
</script>

<template>
  <section class="kb-network-panel">
    <div class="panel-toolbar">
      <div class="toolbar-left">
        <span class="panel-title">网络</span>
        <span class="panel-chips">
          <span class="panel-chip">{{ serviceCount }} 个 Service</span>
          <span v-if="warningCount > 0" class="panel-chip panel-chip--warning">
            {{ warningCount }} 项异常
          </span>
        </span>
      </div>
      <div class="toolbar-right">
        <el-button type="primary" plain size="small" @click="emit('refresh')">
          刷新
        </el-button>
        <el-button
          type="primary"
          plain
          size="small"
          @click="emit('openRelation')"
        >
          在关系图中查看
        </el-button>
      </div>
    </div>

    <div v-loading="loading" class="panel-body">
      <el-empty
        v-if="rows.length === 0"
        class="empty-extra"
        :description="emptyDescription"
        :image-size="60"
      />

      <ul v-else class="net-list">
        <li v-for="row in rows" :key="row.name" class="net-item">
          <div class="net-item__main">
            <span class="net-item__name">{{ row.name }}</span>
            <span class="net-item__meta">
              {{ row.type }} · {{ row.clusterIP }}
            </span>
            <span class="net-item__ports text-mono">
              {{ row.ports || '未声明端口' }}
            </span>
            <el-tag :type="stateType(row.state)" size="small">
              {{ stateText(row.state) }}
            </el-tag>
            <span v-if="row.total > 0" class="net-item__meta">
              后端就绪 {{ row.ready }} / {{ row.total }}
            </span>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.kb-network-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.panel-toolbar {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.toolbar-left {
  display: flex;
  gap: 12px;
  align-items: center;
}

.panel-title {
  font-size: 15px;
  font-weight: 600;
}

.panel-chips {
  display: flex;
  gap: 8px;
}

.panel-chip {
  padding: 2px 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
  border-radius: 10px;
}

.panel-chip--warning {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

.toolbar-right {
  display: flex;
  gap: 8px;
}

.net-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.net-item {
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.net-item__main {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}

.net-item__name {
  font-weight: 600;
  color: var(--el-color-primary);
}

.net-item__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.net-item__ports {
  font-size: 12px;
  color: var(--el-text-color-regular);
}
</style>
