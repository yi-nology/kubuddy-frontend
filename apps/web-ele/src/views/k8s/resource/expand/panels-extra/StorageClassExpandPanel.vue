<script setup lang="ts">
import type { PanelProps } from '../panels/helpers';

/**
 * StorageClass 行展开面板（原版 StorageClassExpandedRow-DWD214jH.js，面板 class sc-expand-panel）。
 *
 * 区块：概览（默认存储类 / 回收策略 / 绑定模式 / 制备器）/ 参数（键值表）。
 * ⚠️ 原版 StorageClass 的字段是扁平的（data.provisioner / data.reclaimPolicy /
 *    data.volumeBindingMode / data.parameters），不在 spec 下面 ⇒ 走 flatValue。
 * ⚠️ 原版「参数」表的第二列表头用的是「制备器」（i18n key 复用），逐字照抄。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { flatValue, rawOf } from '../panels/helpers';
import PanelIcon from '../panels/PanelIcon.vue';

defineOptions({ name: 'StorageClassExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const DEFAULT_CLASS_ANNOTATION = 'storageclass.kubernetes.io/is-default-class';

/** 回收策略 ⇒ tag 类型 + 中文（原版组件内联映射）。 */
const RECLAIM_POLICIES: Record<string, { label: string; tone: string }> = {
  Delete: { label: '删除', tone: 'warning' },
  Retain: { label: '保留', tone: 'success' },
  Recycle: { label: '回收', tone: 'info' },
};

const provisioner = computed(() => flatValue(raw.value, 'provisioner') || '');
const reclaimPolicy = computed(
  () => flatValue(raw.value, 'reclaimPolicy') || 'Delete',
);
const volumeBindingMode = computed(
  () => flatValue(raw.value, 'volumeBindingMode') || 'Immediate',
);
const isDefault = computed(
  () => raw.value?.metadata?.annotations?.[DEFAULT_CLASS_ANNOTATION] === 'true',
);

const reclaimTone = computed(
  () => RECLAIM_POLICIES[reclaimPolicy.value]?.tone ?? 'warning',
);
const reclaimText = computed(
  () => RECLAIM_POLICIES[reclaimPolicy.value]?.label ?? reclaimPolicy.value,
);

const bindingTone = computed(() =>
  volumeBindingMode.value === 'WaitForFirstConsumer' ? 'warning' : 'primary',
);
const bindingText = computed(() =>
  volumeBindingMode.value === 'WaitForFirstConsumer'
    ? '需要时绑定'
    : '立刻绑定',
);

const parameterRows = computed(() => {
  const parameters = flatValue(raw.value, 'parameters');
  if (
    !parameters ||
    typeof parameters !== 'object' ||
    Array.isArray(parameters)
  ) {
    return [];
  }
  return Object.keys(parameters)
    .filter((key) => parameters[key] !== undefined && parameters[key] !== null)
    .map((key) => ({ key, value: String(parameters[key]) }));
});
</script>

<template>
  <div class="kb-expand-panel sc-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="默认存储类">
        <el-tag
          class="text-mono expand-strategy-tag"
          effect="dark"
          size="small"
          :type="isDefault ? 'success' : 'info'"
        >
          {{ isDefault ? '是' : '否' }}
        </el-tag>
      </ExpandField>
      <ExpandField label="回收策略">
        <el-tag
          class="text-mono expand-strategy-tag"
          effect="dark"
          size="small"
          :type="reclaimTone"
        >
          {{ reclaimText }}
        </el-tag>
      </ExpandField>
      <ExpandField label="绑定模式">
        <el-tag
          class="text-mono expand-strategy-tag"
          effect="dark"
          size="small"
          :type="bindingTone"
        >
          {{ bindingText }}
        </el-tag>
      </ExpandField>
      <ExpandField label="制备器" mono>
        <span :title="provisioner">{{ provisioner || '-' }}</span>
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="参数">
      <template #icon><PanelIcon name="setup" /></template>
      <el-table
        v-if="parameterRows.length > 0"
        :data="parameterRows"
        border
        class="width-full"
        row-key="key"
        size="small"
      >
        <el-table-column
          label="参数"
          min-width="140"
          prop="key"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="text-mono">{{ row.key }}</span>
          </template>
        </el-table-column>
        <el-table-column label="制备器" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="text-mono">{{ row.value }}</span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="无参数" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
/* 原版 SC 的字段值是单行省略（sc scope 的 expand-field-value 带 ellipsis）。 */
.sc-expand-panel :deep(.expand-field-value) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.width-full {
  width: 100%;
}
</style>
