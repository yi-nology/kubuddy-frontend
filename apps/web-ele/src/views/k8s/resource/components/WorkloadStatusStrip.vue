<script setup lang="ts">
/**
 * 工作负载发布进度条（原版 WorkloadStatusStrip 的等价实现）。
 *
 * 原版真相源：kuboard v4.3.7.1 的 `WorkloadStatusStrip-CrFwCJ0Q.js`
 * ＋ `workloadStatus-DaTBzgG1.js`（计算层，本仓 `workloadStatus.ts` 逐字移植）。
 *
 * 原版实测（43，Deployment 详情，2026-12-09 同对象对拍）：
 *   「已完成 · 发布进度 · 2 / 2 · 期望 2 · 就绪 2 · 可用 2 · 最新 2 · 不可用 0」
 *   ⇒ 指标集共 5 项（Deployment 不展示「当前」；「最新」= updated）。
 *
 * 结构：徽标（阶段文案）→ 发布进度（标题 + ready/desired + 进度条）→
 *       指标组（期望/就绪/可用|当前/[已调度]/最新/不可用）→
 *       DaemonSet 专属告警条 → 异常条件（可点，emit view-events）。
 */
import { computed, ref, watch } from 'vue';

import DetailIcon from '#/components/DetailIcon.vue';

import {
  computeWorkloadStatus,
  workloadAlerts,
  workloadMetrics,
  workloadPhaseText,
  workloadPhaseTone,
} from '../workloadStatus';

const props = defineProps<{
  /** 工作负载对象（Deployment / StatefulSet / DaemonSet）。 */
  data: any;
}>();

const emit = defineEmits<{
  /** 点「查看事件」/ 异常条件时上抛。 */
  viewEvents: [];
}>();

const status = computed(() => computeWorkloadStatus(props.data));

const metrics = computed(() => workloadMetrics(status.value, props.data));

/** DaemonSet 专属告警条（原版 V()）。 */
const alerts = computed(() => workloadAlerts(status.value));

const tone = computed(() => workloadPhaseTone(status.value.phase));

const phaseText = computed(() =>
  workloadPhaseText(status.value.phase, status.value.isDaemonSet),
);

/** 阶段图标（原版按 tone 选图标）。 */
const phaseIcon = computed(() => {
  switch (status.value.phase) {
    case 'complete': {
      return 'check';
    }
    case 'failed': {
      return 'close';
    }
    case 'progressing': {
      return 'loading';
    }
    default: {
      return 'info';
    }
  }
});

/** 进度条右侧的 ready / desired（原版 J() = min(ready, desired) / desired）。 */
const progressCount = computed(() => {
  const ready = Math.min(status.value.ready, status.value.desired);
  return `${ready} / ${status.value.desired}`;
});

/**
 * 异常条件区（原版 P()：默认只展示前 2 条，多余的用「还有 N 项」展开）。
 *
 * 原版展开后按钮会消失（g.length > P.length 的判定），本仓保留「收起」，
 * 便于来回切换——视觉默认态与原版一致。
 */
const expandConditions = ref(false);

const shownConditions = computed(() =>
  expandConditions.value
    ? status.value.abnormalConditions
    : status.value.abnormalConditions.slice(0, 2),
);

const moreConditionCount = computed(
  () => status.value.abnormalConditions.length - 2,
);

const hasMoreConditions = computed(() => moreConditionCount.value > 0);

// 换对象时复位展开态。
watch(
  () => props.data?.metadata?.uid,
  () => {
    expandConditions.value = false;
  },
);
</script>

<template>
  <section v-if="data" class="strip" :class="`strip--${tone}`">
    <div class="strip__lead">
      <el-tag :type="tone" size="md" class="strip__badge">
        <DetailIcon :name="phaseIcon" :size="14" />
        {{ phaseText }}
      </el-tag>
    </div>

    <div class="strip__rollout">
      <div class="strip__rollout-head">
        <span class="strip__rollout-title">发布进度</span>
        <span class="strip__rollout-count text-mono">{{ progressCount }}</span>
      </div>
      <el-progress
        :percentage="status.progressPercent"
        :status="status.progressStatus"
        :stroke-width="8"
        :show-text="false"
        class="strip__progress"
      />
    </div>

    <div class="strip__metrics">
      <el-tooltip
        v-for="m in metrics"
        :key="m.key"
        :content="m.tip"
        :disabled="!m.tip"
        placement="bottom"
        effect="dark"
        :show-after="200"
      >
        <div
          class="strip__metric"
          :class="m.tone ? `strip__metric--${m.tone}` : ''"
        >
          <span class="strip__metric-label">{{ m.label }}</span>
          <span class="strip__metric-value text-mono">{{ m.value }}</span>
          <span
            v-if="m.revisionShort"
            class="strip__metric-revision"
            :title="m.revision"
          >
            #{{ m.revisionShort }}
          </span>
        </div>
      </el-tooltip>
    </div>

    <!-- DaemonSet 专属告警条（原版 V()） -->
    <div v-if="alerts.length > 0" class="strip__alerts">
      <el-tooltip
        v-for="a in alerts"
        :key="a.key"
        placement="bottom"
        effect="dark"
        :show-after="120"
      >
        <template #reference>
          <div
            class="strip__alert"
            role="button"
            tabindex="0"
            @click="emit('viewEvents')"
          >
            <DetailIcon class="strip__alert-icon" name="warning" :size="16" />
            <span class="strip__alert-type">{{ a.title }}</span>
          </div>
        </template>
        <div class="strip__alert-detail">
          <div class="strip__alert-detail-row">
            <span>{{ a.title }}</span>
            <span class="text-mono">{{ a.detail }}</span>
          </div>
        </div>
      </el-tooltip>
    </div>

    <!-- 异常条件（原版 g()）：默认 2 条，可展开 -->
    <div v-if="shownConditions.length > 0" class="strip__alerts">
      <el-tooltip
        v-for="c in shownConditions"
        :key="c.type + c.reason"
        placement="bottom"
        effect="dark"
        :show-after="120"
      >
        <template #reference>
          <div
            class="strip__alert"
            role="button"
            tabindex="0"
            @click="emit('viewEvents')"
          >
            <DetailIcon class="strip__alert-icon" name="warning" :size="16" />
            <span class="strip__alert-type">{{ c.type }}</span>
            <span class="strip__alert-reason">{{ c.reason || '-' }}</span>
          </div>
        </template>
        <div class="strip__alert-detail">
          <div class="strip__alert-detail-row">
            <span>状态条件</span>
            <span class="text-mono">{{ c.reason || '-' }}</span>
          </div>
          <div class="strip__alert-detail-row">
            <span>信息</span>
            <span class="text-mono">{{ c.message || '-' }}</span>
          </div>
        </div>
      </el-tooltip>
      <el-button
        v-if="hasMoreConditions"
        type="primary"
        size="small"
        @click="expandConditions = !expandConditions"
      >
        {{ expandConditions ? '收起' : `还有 ${moreConditionCount} 项` }}
      </el-button>
      <el-button type="primary" size="small" @click="emit('viewEvents')">
        <DetailIcon name="bell" :size="14" />
        查看事件
      </el-button>
    </div>
  </section>
</template>

<style scoped>
.strip {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
  padding: 12px 16px;
  margin-bottom: 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.strip__rollout {
  min-width: 220px;
}

.strip__rollout-head {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 6px;
}

.strip__rollout-title {
  font-size: 14px;
  font-weight: 600;
}

.strip__rollout-count {
  color: var(--el-text-color-secondary);
}

.strip__metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.strip__metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.strip__metric-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.strip__metric-value {
  font-size: 16px;
  font-weight: 600;
}

.strip__metric--success .strip__metric-value {
  color: var(--el-color-success);
}

.strip__metric--danger .strip__metric-value {
  color: var(--el-color-danger);
}

.strip__metric--warning .strip__metric-value {
  color: var(--el-color-warning);
}

.strip__metric-revision {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.strip__alerts {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  width: 100%;
}

.strip__alert {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  color: var(--el-color-warning);
  cursor: pointer;
}

.strip__alert-detail {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 240px;
}

.strip__alert-detail-row {
  display: flex;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
