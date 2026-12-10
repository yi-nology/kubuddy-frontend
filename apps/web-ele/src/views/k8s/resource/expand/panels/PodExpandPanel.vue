<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Pod 行展开面板（原版 PodExpandedRow-CFW6DX1b.js，面板 class `pod-expand-panel`）。
 *
 * 区块：Pod 信息 / 容器（规格 §1）。容器表：init 在前，init 容器带一枚 init 标签。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { containerStatusTone, podContainerRows, rawOf } from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'PodExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const podIP = computed(() => raw.value?.status?.podIP ?? '');
const hostIP = computed(() => raw.value?.status?.hostIP ?? '');
const nodeName = computed(() => raw.value?.spec?.nodeName ?? '');
const qosClass = computed(() => raw.value?.status?.qosClass ?? '');
const serviceAccount = computed(
  () => raw.value?.spec?.serviceAccountName ?? '',
);

/** 有 hostIP 时渲染「hostIP / nodeName」，否则只渲染 nodeName。 */
const nodeText = computed(() =>
  hostIP.value
    ? `${hostIP.value} / ${nodeName.value || '-'}`
    : nodeName.value || '-',
);

const containers = computed(() => podContainerRows(raw.value));
</script>

<template>
  <div class="kb-expand-panel pod-expand-panel">
    <ExpandCard title="Pod 信息">
      <template #icon><PanelIcon name="info" /></template>
      <ExpandField label="容器组IP" mono>{{ podIP || '-' }}</ExpandField>
      <ExpandField label="所在节点" mono>{{ nodeText }}</ExpandField>
      <ExpandField label="QoS 等级" mono>{{ qosClass || '-' }}</ExpandField>
      <ExpandField label="服务账号" mono>
        {{ serviceAccount || '-' }}
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="容器" variant="wide">
      <template #icon><PanelIcon name="box" /></template>
      <el-table
        v-if="containers.length > 0"
        :data="containers"
        border
        row-key="name"
        size="small"
      >
        <el-table-column label="容器" min-width="140">
          <template #default="{ row }">
            <el-tag
              v-if="row.isInit"
              class="kb-init-tag"
              effect="dark"
              size="small"
              type="warning"
            >
              init
            </el-tag>
            <span class="text-mono">{{ row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="镜像"
          min-width="200"
          prop="image"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="text-mono">{{ row.image || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="150">
          <template #default="{ row }">
            <el-tag
              class="text-mono"
              effect="dark"
              size="small"
              :type="containerStatusTone(row.status)"
            >
              {{ row.status }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="重启" width="90">
          <template #default="{ row }">
            <span
              class="text-mono"
              :style="row.restarts > 0 ? 'color: var(--el-color-warning)' : ''"
            >
              {{ row.restarts }}
            </span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="容器" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.kb-init-tag {
  margin-right: 4px;
}
</style>
