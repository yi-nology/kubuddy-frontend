<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * DaemonSet 行展开面板（原版 DaemonSetExpandedRow-Fyr5iSze.js，面板 class `ds-expand-panel`）。
 *
 * 区块：调度概览 / 更新策略 / 节点选择 / Conditions（规格 §11）。
 * ⚠️ Conditions 只保留 Available；进度色只看 ready 与 desired（不看 phase）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  daemonSetConditions,
  labelsList,
  num,
  progressColor,
  rawOf,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'DaemonSetExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const desired = computed(() => num(raw.value?.status?.desiredNumberScheduled));
const current = computed(() => num(raw.value?.status?.currentNumberScheduled));
const ready = computed(() => num(raw.value?.status?.numberReady));
const updated = computed(() => num(raw.value?.status?.updatedNumberScheduled));
const available = computed(() => num(raw.value?.status?.numberAvailable));
const misscheduled = computed(() => num(raw.value?.status?.numberMisscheduled));

const progressPercent = computed(() =>
  desired.value <= 0
    ? 0
    : Math.min(100, Math.round((ready.value / desired.value) * 100)),
);
const progressStatus = computed(() => {
  if (desired.value === 0 && ready.value === 0) return '';
  if (ready.value === desired.value) return 'success';
  if (ready.value === 0) return 'exception';
  return 'warning';
});

const strategy = computed(() => {
  const type = raw.value?.spec?.updateStrategy?.type;
  return type === 'RollingUpdate' || type === 'OnDelete' ? type : undefined;
});
const rollingUpdate = computed(
  () => raw.value?.spec?.updateStrategy?.rollingUpdate ?? {},
);
const minReadySeconds = computed(() => raw.value?.spec?.minReadySeconds);

const nodeSelector = computed(() =>
  labelsList(raw.value?.spec?.template?.spec?.nodeSelector),
);
const conditions = computed(() => daemonSetConditions(raw.value));
</script>

<template>
  <div class="kb-expand-panel ds-expand-panel">
    <ExpandCard title="调度概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="期望" mono>{{ desired }}</ExpandField>
      <ExpandField label="当前" mono>{{ current }}</ExpandField>
      <ExpandField label="就绪" mono>{{ ready }}</ExpandField>
      <ExpandField label="最新" mono>{{ updated }}</ExpandField>
      <ExpandField label="可用" mono>{{ available }}</ExpandField>
      <ExpandField label="错调度" mono>{{ misscheduled }}</ExpandField>
      <ExpandField full label="进度">
        <el-progress
          :color="progressColor(progressStatus)"
          :percentage="progressPercent"
          :stroke-width="14"
        />
      </ExpandField>
    </ExpandCard>

    <ExpandCard body-class="expand-card-body--2col" title="更新策略">
      <template #icon><PanelIcon name="setup" /></template>
      <ExpandField label="策略">
        <el-tag
          v-if="strategy"
          class="text-mono"
          effect="dark"
          size="small"
          :type="strategy === 'RollingUpdate' ? 'primary' : 'warning'"
        >
          {{ strategy === 'RollingUpdate' ? '滚动更新' : '删除更新' }}
        </el-tag>
        <template v-else>-</template>
      </ExpandField>
      <div v-if="strategy === 'RollingUpdate'">
        <ExpandField label="最大不可用" mono>
          {{ rollingUpdate.maxUnavailable ?? '-' }}
        </ExpandField>
        <ExpandField label="最大增量" mono>
          {{ rollingUpdate.maxSurge ?? '-' }}
        </ExpandField>
      </div>
      <ExpandField label="最短就绪时间" mono>
        {{ minReadySeconds ?? 0 }}
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="节点选择">
      <template #icon><PanelIcon name="discount" /></template>
      <div v-if="nodeSelector.length > 0" class="node-selector-list">
        <el-tag
          v-for="item in nodeSelector"
          :key="item"
          class="text-mono node-selector-tag"
          effect="plain"
          size="small"
          type="info"
        >
          {{ item }}
        </el-tag>
      </div>
      <el-empty v-else description="无节点选择器" :image-size="48" />
    </ExpandCard>

    <ExpandCard plain title="Conditions" variant="table">
      <template #icon><PanelIcon name="warning" /></template>
      <el-table
        v-if="conditions.length > 0"
        :data="conditions"
        border
        size="small"
      >
        <el-table-column label="类型" min-width="140" prop="type" />
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag
              effect="dark"
              size="small"
              :type="row.status === 'True' ? 'success' : 'danger'"
            >
              {{ row.status }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="原因"
          min-width="160"
          prop="reason"
          show-overflow-tooltip
        />
        <el-table-column
          label="信息"
          min-width="220"
          prop="message"
          show-overflow-tooltip
        />
      </el-table>
      <el-empty v-else description="暂无 Conditions" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.node-selector-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.node-selector-tag {
  margin: 0;
}
</style>
