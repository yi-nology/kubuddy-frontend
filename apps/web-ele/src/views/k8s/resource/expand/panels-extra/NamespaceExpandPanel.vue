<script setup lang="ts">
import type { PanelProps } from '../panels/helpers';

/**
 * Namespace 行展开面板（原版 NamespaceExpandedRow-D-hgrB0Q.js，面板 class ns-expand-panel）。
 *
 * 区块：概览（阶段 / 标签数 / 注解数 / 终结器 / 创建时间）/ 标签与注解（键值表）。
 * ⚠️ 概览卡体是 4 列网格（原版 ns scope 的 expand-card-body），第二张卡直接渲染在 el-card__body。
 * ⚠️ 概览卡头图标原版是 ElIconFolderOpened；本仓 PanelIcon 没有 folder，这里内联同风格 svg。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { plainObject, rawOf } from '../panels/helpers';
import PanelIcon from '../panels/PanelIcon.vue';

defineOptions({ name: 'NamespaceExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const phase = computed(() => {
  const value = raw.value?.status?.phase;
  return value === 'Active' || value === 'Terminating' ? value : '';
});
const terminating = computed(() => phase.value === 'Terminating');
const phaseText = computed(() => (terminating.value ? '终止中' : '运行中'));
const phaseTone = computed(() => (terminating.value ? 'danger' : 'success'));

const finalizers = computed(() =>
  Array.isArray(raw.value?.spec?.finalizers) ? raw.value.spec.finalizers : [],
);

const phaseTip = computed(() => {
  if (!terminating.value) return '';
  if (finalizers.value.length > 0) {
    return `命名空间删除中，存在 ${
      finalizers.value.length
    } 个终结器，删除流程可能被阻塞`;
  }
  return '命名空间正在删除（Terminating），删除完成前其中的资源不可用';
});

const finalizersTip = computed(
  () =>
    `存在 ${
      finalizers.value.length
    } 个终结器（finalizers），删除流程可能被阻塞`,
);

const labelRows = computed(() =>
  Object.entries(plainObject(raw.value?.metadata?.labels)).map(
    ([key, value]) => ({ key, value, isLabel: true }),
  ),
);
const annotationRows = computed(() =>
  Object.entries(plainObject(raw.value?.metadata?.annotations)).map(
    ([key, value]) => ({ key, value, isLabel: false }),
  ),
);
const kvRows = computed(() => [...labelRows.value, ...annotationRows.value]);

const labelCount = computed(() => labelRows.value.length);
const annotationCount = computed(() => annotationRows.value.length);
const createdAt = computed(() => raw.value?.metadata?.creationTimestamp || '');
</script>

<template>
  <div class="kb-expand-panel ns-expand-panel">
    <ExpandCard title="概览">
      <template #icon>
        <svg
          aria-hidden="true"
          fill="none"
          height="13"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.8"
          viewBox="0 0 24 24"
          width="13"
        >
          <path
            d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
          />
        </svg>
      </template>
      <ExpandField label="阶段">
        <el-tooltip
          v-if="terminating"
          :content="phaseTip"
          effect="light"
          placement="top"
        >
          <el-tag
            class="text-mono expand-strategy-tag"
            effect="dark"
            size="small"
            :type="phaseTone"
          >
            {{ phaseText }}
          </el-tag>
        </el-tooltip>
        <el-tag
          v-else
          class="text-mono expand-strategy-tag"
          effect="dark"
          size="small"
          :type="phaseTone"
        >
          {{ phaseText }}
        </el-tag>
      </ExpandField>
      <ExpandField label="标签数" mono>{{ labelCount }}</ExpandField>
      <ExpandField label="注解数" mono>{{ annotationCount }}</ExpandField>
      <ExpandField label="终结器">
        <el-tooltip
          v-if="finalizers.length > 0"
          :content="finalizersTip"
          effect="light"
          placement="top"
        >
          <el-tag
            class="text-mono expand-strategy-tag"
            effect="dark"
            size="small"
            type="warning"
          >
            {{ finalizers.length }}
          </el-tag>
        </el-tooltip>
        <span v-else class="text-mono text-color-secondary">无</span>
      </ExpandField>
      <ExpandField label="创建时间" mono>{{ createdAt || '-' }}</ExpandField>
    </ExpandCard>

    <ExpandCard plain title="标签与注解">
      <template #icon><PanelIcon name="discount" /></template>
      <el-table
        v-if="kvRows.length > 0"
        :data="kvRows"
        border
        class="ns-kv-table"
        size="small"
      >
        <el-table-column label="键" min-width="200">
          <template #default="{ row }">
            <span class="text-mono">{{ row.key }}</span>
          </template>
        </el-table-column>
        <el-table-column label="值" min-width="200">
          <template #default="{ row }">
            <span class="text-mono">{{ row.value || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="标签 / 注解" width="110">
          <template #default="{ row }">
            <el-tag
              class="text-mono"
              effect="plain"
              size="small"
              :type="row.isLabel ? 'primary' : 'info'"
            >
              {{ row.isLabel ? '标签' : '注解' }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="无标签" :image-size="48" />
    </ExpandCard>
  </div>
</template>
