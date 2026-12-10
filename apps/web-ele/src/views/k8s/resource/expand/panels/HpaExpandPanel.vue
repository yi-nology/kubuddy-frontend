<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * HorizontalPodAutoscaler 行展开面板（原版 HpaListExpandedRow-BOzfLyYe.js，
 * 面板 class `hpa-expand-panel`）。
 *
 * 区块：伸缩条件 / 事件 / 指标 / 配置（规格 §13）。
 *
 * ⚠️ **本轮只读**：原版 HpaMetricsConfig 带在线编辑（改目标值 / 副本范围并保存），
 *    需要后端写接口，本轮**不做** ⇒ 指标与副本范围只展示，不给输入框。
 * ⚠️ 事件块复用仓库现成的事件查询（#/api/core/k8s 的 k8sGetPath +
 *    detailHelpers 的 eventsPath 口径），原版那个事件列表组件本仓没有。
 */
import { computed, onMounted, ref, watch } from 'vue';

import { k8sGetPath } from '#/api/core/k8s';

import KbEmptyState from '../../components/KbEmptyState.vue';
import ExpandCard from '../blocks/ExpandCard.vue';
import {
  formatPanelTime,
  hpaConditionLabel,
  hpaConditionTone,
  hpaMetricNameLabel,
  hpaMetrics,
  hpaMetricTypeLabel,
  isNil,
  num,
  rawOf,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'HpaExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const clusterId = computed(
  () => props.clusterId || props.row?.__clusterId || '',
);
const namespace = computed(() => raw.value?.metadata?.namespace ?? '');
const uid = computed(() => raw.value?.metadata?.uid ?? '');

// ---------------------------------------------------------------------------
// 伸缩条件
// ---------------------------------------------------------------------------

const conditions = computed(() => {
  const list = raw.value?.status?.conditions;
  return Array.isArray(list) ? list : [];
});

const minReplicas = computed(() => raw.value?.spec?.minReplicas ?? 1);
const maxReplicas = computed(() => raw.value?.spec?.maxReplicas ?? 1);

/** 期望副本数低于下限（TooFewReplicas）⇒ 正常状态提示。 */
function isTooFew(condition: any): boolean {
  return (
    condition?.type === 'ScalingLimited' &&
    condition?.reason === 'TooFewReplicas'
  );
}

/** 期望副本数超出范围（ScalingLimited=True 且非 TooFewReplicas）。 */
function isOutOfRange(condition: any): boolean {
  return (
    condition?.type === 'ScalingLimited' &&
    condition?.status === 'True' &&
    !isTooFew(condition)
  );
}

// ---------------------------------------------------------------------------
// 事件（复用仓库现成的 k8s 事件查询）
// ---------------------------------------------------------------------------

const events = ref<any[]>([]);

async function loadEvents() {
  if (!clusterId.value || !uid.value) {
    events.value = [];
    return;
  }
  const ns = namespace.value
    ? `/api/v1/namespaces/${encodeURIComponent(namespace.value)}/events`
    : '/api/v1/events';
  const selector = `involvedObject.uid=${uid.value}`;
  try {
    const res: any = await k8sGetPath(
      clusterId.value,
      `${ns}?fieldSelector=${encodeURIComponent(selector)}`,
    );
    const items = Array.isArray(res?.items) ? res.items : [];
    events.value = items.toSorted((a: any, b: any) =>
      String(b?.lastTimestamp ?? '') > String(a?.lastTimestamp ?? '') ? 1 : -1,
    );
  } catch {
    events.value = [];
  }
}

onMounted(() => {
  void loadEvents();
});

watch([clusterId, uid, namespace], () => {
  void loadEvents();
});

// ---------------------------------------------------------------------------
// 指标 / 配置
// ---------------------------------------------------------------------------

const metrics = computed(() => hpaMetrics(raw.value));
const currentReplicas = computed(
  () => raw.value?.status?.currentReplicas ?? '-',
);
const desiredReplicas = computed(
  () => raw.value?.status?.desiredReplicas ?? '-',
);

/** 当前值是否已超过目标（迷你进度条的高亮）。 */
function overTarget(row: any): boolean {
  return (
    !isNil(row.currentPercent) &&
    !isNil(row.targetPercent) &&
    row.currentPercent >= row.targetPercent
  );
}
</script>

<template>
  <div class="kb-expand-panel hpa-expand-panel">
    <ExpandCard plain title="伸缩条件">
      <template #icon><PanelIcon name="monitor" /></template>
      <div v-if="conditions.length > 0" class="hpa-conditions">
        <div
          v-for="(condition, index) in conditions"
          :key="index"
          class="condition"
        >
          <div class="condition__head">
            <div class="condition__title">
              <el-icon
                :class="{
                  failed: hpaConditionTone(condition) === 'failed',
                  success: hpaConditionTone(condition) === 'success',
                  unknown: hpaConditionTone(condition) === 'unknown',
                }"
              >
                <PanelIcon
                  :name="
                    hpaConditionTone(condition) === 'success'
                      ? 'success'
                      : hpaConditionTone(condition) === 'failed'
                        ? 'failed'
                        : 'unknown'
                  "
                />
              </el-icon>
              <span class="condition__type">
                {{ hpaConditionLabel(condition) }}
              </span>
            </div>
            <div class="condition__meta">
              <span class="text-mono condition__reason">
                {{ condition.reason }}
              </span>
              <span class="text-mono condition__time">
                {{ formatPanelTime(condition.lastTransitionTime) }}
              </span>
            </div>
          </div>
          <div class="condition__message">
            {{ condition.message }}
            <div v-if="isTooFew(condition)" class="min-hint">
              期望副本数低于下限 {{ minReplicas }}（指标低于目标），副本保持
              {{ minReplicas }}。这是正常状态，不是故障。
            </div>
            <div v-else-if="isOutOfRange(condition)" class="failed">
              期望副本数的值超出了 {{ minReplicas }} -
              {{ maxReplicas }} 的范围。如果您设置的最小副本数为
              1，请忽略此消息。
            </div>
          </div>
        </div>
      </div>
      <KbEmptyState
        v-else
        compact
        description="伸缩控制器尚未上报任何条件。请确认集群已安装 metrics-server，且目标工作负载开放了 scale 子资源。"
        title="暂无伸缩条件"
      />
    </ExpandCard>

    <ExpandCard plain title="事件">
      <template #icon><PanelIcon name="bell" /></template>
      <!--
        列与原版一致：原因 / 时间 / 次数 / 信息（原版 i18n 的 headerReason /
        headerTime / headerCount / headerMessage）。
        ⚠️ 空态走 el-table 的 #empty 插槽而不是替掉整张表 —— 原版空态下**表头仍在**
        （实测 orig 面板文本：「事件 原因 时间 次数 信息 没有与 … 关联的事件」）。
      -->
      <el-table :data="events" border max-height="280px" size="small">
        <el-table-column label="原因" min-width="140" prop="reason" />
        <el-table-column label="时间" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="text-mono">
              {{ formatPanelTime(row.lastTimestamp) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="次数" width="80">
          <template #default="{ row }">
            <span class="text-mono">{{ num(row.count) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="信息"
          min-width="220"
          prop="message"
          show-overflow-tooltip
        />
        <!-- 原版 noevents 文案：没有与 {regardingName} 关联的事件 -->
        <template #empty>
          <el-empty
            :description="`没有与 ${raw.metadata?.name ?? ''} 关联的事件`"
            :image-size="48"
          />
        </template>
      </el-table>
    </ExpandCard>

    <ExpandCard plain title="指标 / 配置">
      <template #icon><PanelIcon name="odometer" /></template>
      <el-table v-if="metrics.length > 0" :data="metrics" size="small">
        <el-table-column label="指标" min-width="180">
          <template #default="{ row }">
            <div class="hpa-mtable__metric">
              <span class="hpa-mname">
                {{ hpaMetricNameLabel(row.name) }}
              </span>
              <span class="hpa-mtype">
                {{ hpaMetricTypeLabel(row.type) }}
              </span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="目标" min-width="160">
          <template #default="{ row }">
            <span class="text-mono hpa-mtable__value">{{ row.target }}</span>
            <span v-if="row.type !== 'Resource'" class="hpa-mtable__calc">
              每个 Pod 的平均值
            </span>
          </template>
        </el-table-column>
        <el-table-column label="当前" min-width="180">
          <template #default="{ row }">
            <div v-if="row.currentPercent != null" class="hpa-mtable__current">
              <div class="hpa-mini-track">
                <div
                  class="hpa-mini-track__fill"
                  :class="{ 'is-over': overTarget(row) }"
                  :style="{ width: `${row.currentPercent}%` }"
                ></div>
                <div
                  v-if="row.targetPercent != null"
                  class="hpa-mini-track__mark"
                  :style="{ left: `${row.targetPercent}%` }"
                ></div>
                <div
                  class="hpa-mini-track__dot"
                  :style="{ left: `${row.currentPercent}%` }"
                ></div>
              </div>
              <span class="text-mono hpa-mtable__value">{{ row.current }}</span>
            </div>
            <span
              v-else-if="row.current !== '-'"
              class="text-mono hpa-mtable__value"
            >
              {{ row.current }}
            </span>
            <span v-else class="hpa-mtable__missing">
              <span>无数据</span>
              <el-tooltip
                content="指标接口没有返回数据。请确认集群已安装 metrics-server（或该指标类型对应的指标提供方）。"
                effect="light"
                placement="top"
              >
                <el-icon class="hpa-mtable__missing-icon">
                  <PanelIcon name="question" />
                </el-icon>
              </el-tooltip>
            </span>
          </template>
        </el-table-column>
        <!--
          第 4 列「调整」：原版指标表就是 4 列（实测表头 ['指标','目标','当前','']，
          第 4 列在只读态渲染一颗「调整」按钮，点开才出现目标值输入框 + 保存）。
          ⚠️ 在线调整需要后端 PATCH 接口，本轮未接 ⇒ 按钮以禁用态呈现，
             不伪造可用功能（点击不会改任何东西）。
        -->
        <el-table-column width="80">
          <template #default>
            <el-tooltip
              content="在线调整目标值需要后端写接口，当前版本暂未提供（本轮为只读展示）"
              effect="light"
              placement="top"
            >
              <el-button disabled link type="primary">调整</el-button>
            </el-tooltip>
          </template>
        </el-table-column>
      </el-table>
      <KbEmptyState
        v-else
        compact
        description="该自动伸缩对象没有声明任何指标，伸缩控制器缺少伸缩依据。"
        title="未配置指标"
      />

      <div class="hpa-replica">
        <span class="hpa-replica__label">副本范围</span>
        <span class="text-mono hpa-replica__value">
          {{ minReplicas }} – {{ maxReplicas }}
        </span>
        <span class="text-mono hpa-replica__meta">
          当前 {{ currentReplicas }} · 期望 {{ desiredReplicas }}
        </span>
      </div>
    </ExpandCard>
  </div>
</template>

<style scoped>
.hpa-conditions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.condition__head {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.condition__title {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
}

.condition__meta {
  display: flex;
  gap: 12px;
  align-items: center;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.condition__message {
  margin-top: 4px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-secondary);
}

.min-hint {
  margin-top: 4px;
  color: var(--el-color-success);
}

.failed {
  margin-top: 4px;
  color: var(--el-color-danger);
}

.success {
  color: var(--el-color-success);
}

.unknown {
  color: var(--el-text-color-secondary);
}

.hpa-mtable__metric {
  display: flex;
  gap: 6px;
  align-items: center;
}

.hpa-mname {
  font-weight: 600;
}

.hpa-mtype {
  padding: 0 6px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}

.hpa-mtable__value {
  margin-right: 8px;
}

.hpa-mtable__calc {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.hpa-mtable__current {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.hpa-mini-track {
  position: relative;
  width: 100%;
  height: 6px;
  background: var(--el-fill-color-light);
  border-radius: 3px;
}

.hpa-mini-track__fill {
  height: 100%;
  background: var(--el-color-primary);
  border-radius: 3px;
}

.hpa-mini-track__fill.is-over {
  background: var(--el-color-danger);
}

.hpa-mini-track__mark {
  position: absolute;
  top: -2px;
  width: 2px;
  height: 10px;
  background: var(--el-text-color-secondary);
}

.hpa-mini-track__dot {
  position: absolute;
  top: -1px;
  width: 8px;
  height: 8px;
  background: var(--el-color-primary);
  border-radius: 50%;
  transform: translateX(-50%);
}

.hpa-mtable__missing {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.hpa-replica {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-top: 8px;
  font-size: 12px;
}

.hpa-replica__label {
  color: var(--el-text-color-secondary);
}

.hpa-replica__meta {
  color: var(--el-text-color-secondary);
}
</style>
