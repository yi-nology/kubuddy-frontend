<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Deployment 行展开面板（原版 DeploymentExpandedRow-BAO0JFKf.js，
 * 面板 class `deployment-expand-panel`）。
 *
 * 区块：副本概览 / Conditions（规格 §2）。
 * Conditions 只保留 Available / Progressing / ReplicaFailure（按 type 过滤）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  deploymentConditions,
  progressColor,
  rawOf,
  workloadStatus,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'DeploymentExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const status = computed(() => workloadStatus(raw.value));
const conditions = computed(() => deploymentConditions(raw.value));

/** 副本数与期望不一致时的提示（当前副本 / 期望）。 */
const gapHint = computed(() => {
  const current = status.value.current;
  const desired = status.value.desired;
  if (current === desired) return '';
  return `当前副本 ${current} / 期望 ${desired} · 实际副本数与期望不一致（滚动更新 / 缩容进行中）`;
});
</script>

<template>
  <div class="kb-expand-panel deployment-expand-panel">
    <ExpandCard title="副本概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="期望" mono>{{ status.desired ?? '-' }}</ExpandField>
      <ExpandField label="就绪" mono>{{ status.ready ?? '-' }}</ExpandField>
      <ExpandField label="可用" mono>{{ status.available ?? '-' }}</ExpandField>
      <ExpandField label="最新" mono>{{ status.updated ?? '-' }}</ExpandField>
      <ExpandField full label="进度">
        <el-progress
          :color="progressColor(status.progressStatus)"
          :percentage="status.progressPercent"
          :stroke-width="14"
        />
        <div v-if="gapHint" class="expand-field-hint">{{ gapHint }}</div>
      </ExpandField>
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
