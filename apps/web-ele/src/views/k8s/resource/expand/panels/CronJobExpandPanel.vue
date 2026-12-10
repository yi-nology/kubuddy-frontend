<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * CronJob 行展开面板（原版 CronJobExpandedRow-1XV5u3g0.js，面板 class `cron-expand-panel`）。
 *
 * 区块：概览 / 时间 / 镜像（规格 §14）。
 * ⚠️ 原版时间字段用 KbTime 组件渲染，本仓没有该组件 ⇒ 直接展示原始时间戳字符串。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { rawOf } from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'CronJobExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const schedule = computed(() => raw.value?.spec?.schedule ?? '');
const suspend = computed(() => raw.value?.spec?.suspend === true);
const concurrencyPolicy = computed(() => {
  const policy = raw.value?.spec?.concurrencyPolicy;
  return ['Allow', 'Forbid', 'Replace'].includes(policy) ? policy : undefined;
});
const activeCount = computed(() => {
  const list = raw.value?.status?.active;
  return Array.isArray(list) ? list.length : 0;
});
const startingDeadline = computed(
  () => raw.value?.spec?.startingDeadlineSeconds,
);
const successfulHistory = computed(
  () => raw.value?.spec?.successfulJobsHistoryLimit,
);
const failedHistory = computed(() => raw.value?.spec?.failedJobsHistoryLimit);
const timeZone = computed(() => raw.value?.spec?.timeZone ?? '');

const lastScheduleTime = computed(
  () => raw.value?.status?.lastScheduleTime ?? '',
);
const lastSuccessfulTime = computed(
  () => raw.value?.status?.lastSuccessfulTime ?? '',
);

const images = computed(() => {
  const list = raw.value?.spec?.jobTemplate?.spec?.template?.spec?.containers;
  if (!Array.isArray(list)) return [];
  return list.map((item) => item?.image).filter(Boolean);
});
</script>

<template>
  <div class="kb-expand-panel cron-expand-panel">
    <ExpandCard title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="调度计划" mono>{{ schedule ?? '-' }}</ExpandField>
      <ExpandField label="挂起" mono>{{ suspend ? '是' : '否' }}</ExpandField>
      <ExpandField label="并发策略">
        <el-tag
          v-if="concurrencyPolicy"
          class="text-mono"
          effect="dark"
          size="small"
          :type="
            concurrencyPolicy === 'Allow'
              ? 'primary'
              : concurrencyPolicy === 'Forbid'
                ? 'warning'
                : 'danger'
          "
        >
          {{
            concurrencyPolicy === 'Allow'
              ? '允许'
              : concurrencyPolicy === 'Forbid'
                ? '禁止'
                : '替换'
          }}
        </el-tag>
        <template v-else>-</template>
      </ExpandField>
      <ExpandField label="活跃任务" mono>{{ activeCount }}</ExpandField>
      <ExpandField label="启动截止时间" mono>
        {{ startingDeadline ?? '-' }}
      </ExpandField>
      <ExpandField label="成功历史限制" mono>
        {{ successfulHistory ?? '-' }}
      </ExpandField>
      <ExpandField label="失败历史限制" mono>
        {{ failedHistory ?? '-' }}
      </ExpandField>
      <ExpandField label="时区" mono>{{ timeZone || '-' }}</ExpandField>
    </ExpandCard>

    <ExpandCard body-class="expand-card-body--2col" title="时间">
      <template #icon><PanelIcon name="timer" /></template>
      <ExpandField label="上次调度" mono>
        {{ lastScheduleTime || '-' }}
      </ExpandField>
      <ExpandField label="上次成功" mono>
        {{ lastSuccessfulTime || '-' }}
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="镜像">
      <template #icon><PanelIcon name="picture" /></template>
      <div v-if="images.length > 0" class="cron-image-list">
        <el-tag
          v-for="image in images"
          :key="image"
          class="text-mono cron-image-tag"
          effect="plain"
          size="small"
          type="info"
        >
          {{ image }}
        </el-tag>
      </div>
      <el-empty v-else description="无镜像" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.cron-image-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.cron-image-tag {
  margin: 0;
}
</style>
