<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * StatefulSet 行展开面板（原版 StatefulSetExpandedRow-DHs2muIG.js，
 * 面板 class `sts-expand-panel`）。
 *
 * 区块：副本概览 / 更新策略 / 存储卷模板 / Conditions（规格 §12）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  abbreviateAccessModes,
  num,
  progressColor,
  rawOf,
  statefulSetConditions,
  volumeClaimTemplates,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'StatefulSetExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const desired = computed(() => num(raw.value?.spec?.replicas));
const ready = computed(() => num(raw.value?.status?.readyReplicas));
const current = computed(() => num(raw.value?.status?.currentReplicas));
const updated = computed(() => num(raw.value?.status?.updatedReplicas));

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
const partition = computed(
  () => raw.value?.spec?.updateStrategy?.rollingUpdate?.partition,
);
const serviceName = computed(() => raw.value?.spec?.serviceName ?? '');

const templates = computed(() => volumeClaimTemplates(raw.value));
const conditions = computed(() => statefulSetConditions(raw.value));
</script>

<template>
  <div class="kb-expand-panel sts-expand-panel">
    <ExpandCard title="副本概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="期望" mono>{{ desired }}</ExpandField>
      <ExpandField label="就绪" mono>{{ ready }}</ExpandField>
      <ExpandField label="当前" mono>{{ current }}</ExpandField>
      <ExpandField label="最新" mono>{{ updated }}</ExpandField>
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
      <ExpandField v-if="strategy === 'RollingUpdate'" label="更新分区" mono>
        {{ partition ?? '-' }}
      </ExpandField>
      <ExpandField label="服务名" mono>{{ serviceName || '-' }}</ExpandField>
    </ExpandCard>

    <ExpandCard plain title="存储卷模板" variant="table">
      <template #icon><PanelIcon name="coins" /></template>
      <el-table
        v-if="templates.length > 0"
        :data="templates"
        border
        row-key="name"
        size="small"
      >
        <el-table-column
          label="PVC 名称"
          min-width="140"
          prop="name"
          show-overflow-tooltip
        />
        <el-table-column label="访问模式" min-width="150">
          <template #default="{ row }">
            <span class="text-mono">{{
              abbreviateAccessModes(row.accessModes)
            }}</span>
          </template>
        </el-table-column>
        <el-table-column label="请求容量" min-width="110">
          <template #default="{ row }">
            <span class="text-mono">{{ row.storage ?? '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="存储类" min-width="120">
          <template #default="{ row }">
            <span class="text-mono">{{ row.storageClassName ?? '-' }}</span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="无存储卷模板" :image-size="48" />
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
