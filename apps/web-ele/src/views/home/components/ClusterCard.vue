<script setup lang="ts">
import type { ClusterUsage } from '../helpers';

/**
 * 集群卡片（对齐原版 v4.3.7.1 ClusterCard）。
 *
 * 原版：div.cluster-card（选中加 .cluster-card--selected，role=button）
 *   ├ div.cluster-card__header   名称 + KbStatusPill（导入态优先于健康态）
 *   ├ div.cluster-card__usage    仅选中且用量可用时：CPU / 内存两条进度条
 *   └ div.cluster-card__footer   版本 + 「N 项同步异常」
 */
import { computed } from 'vue';

import { HOME_TEXT } from '../constants';
import { clampPercent, toneForPercent } from '../helpers';
import KbStatusPill from './KbStatusPill.vue';

defineOptions({ name: 'ClusterCard' });

const props = withDefaults(
  defineProps<{
    clusterId: string;
    clusterName: string;
    clusterVersion?: string;
    healthStatus?: string;
    importStatus?: string;
    isSelected?: boolean;
    issueCount?: number;
    usage?: ClusterUsage | null;
  }>(),
  {
    clusterVersion: '',
    healthStatus: 'unknown',
    importStatus: '',
    isSelected: false,
    issueCount: 0,
    usage: null,
  },
);

const emit = defineEmits<{ (e: 'select'): void }>();

/** 状态胶囊（原版 u()：导入态优先，其次健康态）。 */
const pill = computed<{
  label: string;
  tone: 'danger' | 'neutral' | 'success' | 'warning';
}>(() => {
  if (props.importStatus === 'importing') {
    return { label: HOME_TEXT.importing, tone: 'warning' };
  }
  if (props.importStatus === 'failed') {
    return { label: HOME_TEXT.importFailed, tone: 'danger' };
  }
  if (props.healthStatus === 'error') {
    return { label: HOME_TEXT.unhealthy, tone: 'danger' };
  }
  if (props.healthStatus === 'ready') {
    return { label: HOME_TEXT.healthy, tone: 'success' };
  }
  return { label: HOME_TEXT.unknown, tone: 'neutral' };
});

interface UsageBar {
  key: string;
  label: string;
  tone: 'danger' | 'primary' | 'warning';
  value: string;
  width: string;
}

/** 用量条（原版 c()：只对选中集群且用量可用时渲染）。 */
const usageBars = computed<UsageBar[]>(() => {
  const usage = props.usage;
  if (!props.isSelected || !usage?.available) return [];
  const build = (key: string, label: string, raw: number): UsageBar => {
    const percent = clampPercent(raw) ?? 0;
    return {
      key,
      label,
      tone: toneForPercent(raw),
      value: `${percent.toFixed(1)}%`,
      width: `${percent.toFixed(1)}%`,
    };
  };
  return [
    build('cpu', HOME_TEXT.clusterUsageCpu, usage.cpuPercent),
    build('memory', HOME_TEXT.clusterUsageMemory, usage.memoryPercent),
  ];
});

const issueText = computed(() => HOME_TEXT.clusterIssues(props.issueCount));
</script>

<template>
  <div
    class="cluster-card"
    :class="{ 'cluster-card--selected': isSelected }"
    :aria-pressed="isSelected ? 'true' : 'false'"
    data-testid="dashboard-cluster-card"
    role="button"
    tabindex="0"
    @click="emit('select')"
    @keydown.enter.prevent="emit('select')"
    @keydown.space.prevent="emit('select')"
  >
    <div class="cluster-card__header">
      <span class="cluster-card__name">{{ clusterName }}</span>
      <KbStatusPill
        :tone="pill.tone"
        data-testid="dashboard-cluster-card-health"
        dot
        size="sm"
      >
        {{ pill.label }}
      </KbStatusPill>
    </div>
    <div
      v-if="usageBars.length > 0"
      class="cluster-card__usage"
      data-testid="dashboard-cluster-usage"
    >
      <div v-for="bar in usageBars" :key="bar.key" class="usage-bar">
        <span class="usage-bar__label">{{ bar.label }}</span>
        <span class="usage-bar__track">
          <span
            class="usage-bar__fill"
            :class="`usage-bar__fill--${bar.tone}`"
            :style="{ width: bar.width }"
          ></span>
        </span>
        <span class="usage-bar__value">{{ bar.value }}</span>
      </div>
    </div>
    <div class="cluster-card__footer">
      <span class="cluster-card__version">{{ clusterVersion }}</span>
      <span
        v-if="issueCount > 0"
        class="cluster-card__issue"
        :title="issueText"
      >
        <i class="el-icon">
          <svg
            aria-hidden="true"
            fill="none"
            height="1em"
            viewBox="0 0 24 24"
            width="1em"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
          >
            <path d="M12 2 2 21h20L12 2Z" />
            <path d="M12 9v5M12 18h.01" />
          </svg>
        </i>
        {{ issueText }}
      </span>
    </div>
  </div>
</template>
