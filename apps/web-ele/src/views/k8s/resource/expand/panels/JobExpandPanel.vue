<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Job 行展开面板（原版 JobExpandedRow-D3qH2L2z.js，面板 class `job-expand-panel`）。
 *
 * 区块：概览 / 时间 / Conditions（规格 §15）。
 * ⚠️ Conditions 过滤 Complete / Failed / Suspended / FailureTarget，
 *    并按 Failed → Complete → Suspended → FailureTarget 排序。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  conditionOf,
  formatDuration,
  isNil,
  jobConditions,
  jobDurationMs,
  num,
  progressColor,
  rawOf,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'JobExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const succeeded = computed(() => num(raw.value?.status?.succeeded));
const failed = computed(() => num(raw.value?.status?.failed));
const active = computed(() => num(raw.value?.status?.active));
const ready = computed(() => raw.value?.status?.ready);
const parallelism = computed(() => raw.value?.spec?.parallelism);
const backoffLimit = computed(() => raw.value?.spec?.backoffLimit);
const ttl = computed(() => raw.value?.spec?.ttlSecondsAfterFinished);
const suspend = computed(() => raw.value?.spec?.suspend === true);
const completions = computed(() => raw.value?.spec?.completions);

const progressPercent = computed(() => {
  const total = completions.value;
  if (!isNil(total) && total > 0) {
    return Math.min(100, Math.round((succeeded.value / total) * 100));
  }
  return conditionOf(raw.value, 'Complete')?.status === 'True' ? 100 : 0;
});

const progressStatus = computed(() => {
  if (conditionOf(raw.value, 'Failed')?.status === 'True') return 'exception';
  if (conditionOf(raw.value, 'Complete')?.status === 'True') return 'success';
  if (active.value > 0) return 'warning';
  return '';
});

const startTime = computed(() => raw.value?.status?.startTime ?? '');
const completionTime = computed(() => raw.value?.status?.completionTime ?? '');
const duration = computed(() => formatDuration(jobDurationMs(raw.value)));

const conditions = computed(() => jobConditions(raw.value));
</script>

<template>
  <div class="kb-expand-panel job-expand-panel">
    <ExpandCard title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="完成" mono>
        {{ succeeded }}/{{ completions ?? '-' }}
      </ExpandField>
      <ExpandField label="失败" mono>{{ failed }}</ExpandField>
      <ExpandField label="运行中" mono>{{ active }}</ExpandField>
      <ExpandField label="就绪" mono>{{ ready ?? '-' }}</ExpandField>
      <ExpandField label="并行" mono>{{ parallelism ?? '-' }}</ExpandField>
      <ExpandField label="重试上限" mono>{{ backoffLimit ?? '-' }}</ExpandField>
      <ExpandField label="TTL 清理" mono>{{ ttl ?? '-' }}</ExpandField>
      <ExpandField label="挂起" mono>{{ suspend ? '是' : '否' }}</ExpandField>
      <ExpandField full label="进度">
        <el-progress
          :color="progressColor(progressStatus)"
          :percentage="progressPercent"
          :stroke-width="14"
        />
      </ExpandField>
    </ExpandCard>

    <ExpandCard body-class="expand-card-body--2col" title="时间">
      <template #icon><PanelIcon name="timer" /></template>
      <ExpandField label="开始时间" mono>{{ startTime || '-' }}</ExpandField>
      <ExpandField label="完成时间" mono>
        {{ completionTime || '-' }}
      </ExpandField>
      <ExpandField label="时长" mono>{{ duration }}</ExpandField>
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
