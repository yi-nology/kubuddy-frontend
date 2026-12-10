<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * CustomResourceDefinition 行展开面板（原版 CrdExpandedRow-FKtLCPEc.js，
 * 面板 class `crd-expand-panel`）。
 *
 * 区块：概览 / 版本明细（规格 §10）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { crdDiagnosis, crdPrinterColumns, crdVersions, rawOf } from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'CrdExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const apiGroup = computed(() => raw.value?.spec?.group ?? '');
const kind = computed(() => raw.value?.spec?.names?.kind ?? '');
const scope = computed(() => raw.value?.spec?.scope ?? '');
const shortNames = computed(() => {
  const list = raw.value?.spec?.names?.shortNames;
  return Array.isArray(list) ? list : [];
});
const versions = computed(() => crdVersions(raw.value));
const storedVersions = computed(() => {
  const list = raw.value?.status?.storedVersions;
  return Array.isArray(list) ? list : [];
});
const conversion = computed(() => raw.value?.spec?.conversion?.strategy || '');
const printerColumns = computed(() => crdPrinterColumns(raw.value));
const diagnosis = computed(() => crdDiagnosis(raw.value));

const scopeText = computed(() => {
  if (scope.value === 'Cluster') return '集群级';
  if (scope.value === 'Namespaced') return '命名空间级';
  return '-';
});

const conversionText = computed(() => {
  if (!conversion.value) return '无';
  return conversion.value === 'Webhook' ? 'Webhook' : conversion.value;
});

const diagnosisTone = computed(() => {
  switch (diagnosis.value.level) {
    case 'danger': {
      return 'danger';
    }
    case 'normal': {
      return 'success';
    }
    case 'warning': {
      return 'warning';
    }
    default: {
      return 'info';
    }
  }
});
</script>

<template>
  <div class="kb-expand-panel crd-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="files" /></template>
      <ExpandField label="API 组" mono>{{ apiGroup || '-' }}</ExpandField>
      <ExpandField label="Kind" mono>{{ kind || '-' }}</ExpandField>
      <ExpandField label="作用范围">
        <el-tag
          class="text-mono"
          effect="dark"
          size="small"
          :type="scope === 'Cluster' ? 'warning' : 'primary'"
        >
          {{ scopeText }}
        </el-tag>
      </ExpandField>
      <ExpandField label="版本数" mono>{{ versions.length }}</ExpandField>
      <ExpandField label="存储版本" mono>
        {{ storedVersions.join(', ') || '-' }}
      </ExpandField>
      <ExpandField label="转换策略" mono>{{ conversionText }}</ExpandField>
      <ExpandField v-if="shortNames.length > 0" label="短名">
        <div class="crd-shortnames">
          <el-tag
            v-for="name in shortNames"
            :key="name"
            class="text-mono"
            effect="plain"
            size="small"
            type="info"
          >
            {{ name }}
          </el-tag>
        </div>
      </ExpandField>
      <ExpandField label="状态诊断">
        <el-tooltip
          v-if="diagnosis.level !== 'normal'"
          :content="diagnosis.message || diagnosis.title"
          effect="light"
          placement="top"
        >
          <el-tag
            class="text-mono"
            effect="dark"
            size="small"
            :type="diagnosisTone"
          >
            {{ diagnosis.title }}
          </el-tag>
        </el-tooltip>
        <el-tag
          v-else
          class="text-mono"
          effect="dark"
          size="small"
          :type="diagnosisTone"
        >
          {{ diagnosis.title }}
        </el-tag>
      </ExpandField>
      <ExpandField v-if="printerColumns.length > 0" label="自定义列">
        <div class="crd-shortnames">
          <el-tag
            v-for="column in printerColumns"
            :key="column.name"
            class="text-mono"
            effect="plain"
            size="small"
            type="info"
          >
            {{ column.name }}
          </el-tag>
        </div>
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="版本明细">
      <template #icon><PanelIcon name="chart" /></template>
      <el-table v-if="versions.length > 0" :data="versions" border size="small">
        <el-table-column label="版本" min-width="100">
          <template #default="{ row }">
            <span class="text-mono">{{ row.name || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="服务中" width="90">
          <template #default="{ row }">
            <el-tag
              class="text-mono"
              effect="plain"
              size="small"
              :type="row.served ? 'success' : 'info'"
            >
              {{ row.served ? '✓' : '✕' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="存储" width="90">
          <template #default="{ row }">
            <el-tag
              class="text-mono"
              effect="plain"
              size="small"
              :type="row.storage ? 'primary' : 'info'"
            >
              {{ row.storage ? '✓' : '✕' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="已弃用" width="100">
          <template #default="{ row }">
            <el-tag
              class="text-mono"
              effect="plain"
              size="small"
              :type="row.deprecated ? 'warning' : 'info'"
            >
              {{ row.deprecated ? '✓' : '✕' }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="无版本" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.crd-shortnames {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>
