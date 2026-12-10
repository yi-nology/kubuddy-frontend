<script setup lang="ts">
import type { PanelProps } from '../panels/helpers';

/**
 * IngressClass 行展开面板（原版 IngressClassExpandedRow-Dd_X9uAH.js，面板 class ic-expand-panel）。
 *
 * 区块：概览（控制器 / 默认类 / 参数 / 创建时间）/ 参数引用（el-descriptions，
 * 仅在 spec.parameters 存在时渲染）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { rawOf } from '../panels/helpers';
import PanelIcon from '../panels/PanelIcon.vue';

defineOptions({ name: 'IngressClassExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const DEFAULT_CLASS_ANNOTATION = 'ingressclass.kubernetes.io/is-default-class';
const DEFAULT_CLASS_TIP =
  '未指定 IngressClassName 的 Ingress 将默认使用此控制器（ingressclass.kubernetes.io/is-default-class）';

const controller = computed(() => raw.value?.spec?.controller || '');
const createdAt = computed(() => raw.value?.metadata?.creationTimestamp || '');
const isDefault = computed(
  () => raw.value?.metadata?.annotations?.[DEFAULT_CLASS_ANNOTATION] === 'true',
);

const parameters = computed(() => {
  const value = raw.value?.spec?.parameters;
  if (!value || typeof value !== 'object') return null;
  return {
    apiGroup: value.apiGroup || '',
    kind: value.kind || '',
    name: value.name || '',
    scope: value.scope || '',
    namespace: value.namespace || '',
  };
});

/** 原版参数摘要：kind+name ⇒ apiGroup/kind/name；只有 kind ⇒ kind；否则 name。 */
const parametersText = computed(() => {
  const value = parameters.value;
  if (!value) return '';
  if (value.kind && value.name) {
    const group = value.apiGroup ? `${value.apiGroup}/` : '';
    return `${group}${value.kind}/${value.name}`;
  }
  if (value.kind) return value.kind;
  return value.name || '';
});
</script>

<template>
  <div class="kb-expand-panel ic-expand-panel">
    <ExpandCard title="概览">
      <template #icon><PanelIcon name="connection" /></template>
      <ExpandField label="控制器">
        <el-tooltip
          v-if="controller"
          :content="controller"
          effect="light"
          placement="top"
        >
          <span class="text-mono">{{ controller }}</span>
        </el-tooltip>
        <span v-else class="text-color-secondary">-</span>
      </ExpandField>
      <ExpandField label="默认类">
        <el-tooltip
          v-if="isDefault"
          :content="DEFAULT_CLASS_TIP"
          effect="light"
          placement="top"
        >
          <el-tag
            class="text-mono expand-strategy-tag"
            effect="dark"
            size="small"
            type="primary"
          >
            默认
          </el-tag>
        </el-tooltip>
        <span v-else class="text-color-secondary">-</span>
      </ExpandField>
      <ExpandField label="参数">
        <span v-if="parametersText" class="text-mono">{{
          parametersText
        }}</span>
        <span v-else class="text-color-secondary">无参数</span>
      </ExpandField>
      <ExpandField label="创建时间" mono>{{ createdAt || '-' }}</ExpandField>
    </ExpandCard>

    <ExpandCard v-if="parameters" plain title="参数引用">
      <template #icon><PanelIcon name="setup" /></template>
      <div class="ic-params">
        <el-descriptions :column="2" border class="ic-params-desc" size="small">
          <el-descriptions-item label="Kind">
            <span class="text-mono">{{ parameters.kind || '-' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="名称">
            <span class="text-mono">{{ parameters.name || '-' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="API 组">
            <span class="text-mono">{{ parameters.apiGroup || '-' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="作用范围">
            <span class="text-mono">{{ parameters.scope || '-' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="名称空间">
            <span class="text-mono">{{ parameters.namespace || '-' }}</span>
          </el-descriptions-item>
        </el-descriptions>
      </div>
    </ExpandCard>
  </div>
</template>

<style scoped>
.ic-params {
  max-width: 100%;
}

.ic-params :deep(.el-descriptions__label) {
  font-weight: 500;
}
</style>
