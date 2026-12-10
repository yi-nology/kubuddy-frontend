<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * ServiceAccount 行展开面板（原版 ServiceAccountExpandedRow-DYv1YJpN.js，
 * 面板 class `sa-expand-panel`）。
 *
 * 区块：概览 / 引用的 Secret / 镜像拉取 Secret / 标签（规格 §8）。
 * ⚠️ 集群版本未知时按 >= 1.24 处理（提示语走 1.24+ 分支）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  isK8sAtLeast124,
  labelsList,
  rawOf,
  saAutoMount,
  saImagePullSecretNames,
  saSecretNames,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'ServiceAccountExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const autoMount = computed(() => saAutoMount(raw.value));
const secretNames = computed(() => saSecretNames(raw.value));
const imagePullSecretNames = computed(() => saImagePullSecretNames(raw.value));
const labelChips = computed(() => labelsList(raw.value?.metadata?.labels));

/** 集群版本判定（缺版本按 >= 1.24）。 */
const isNewer = computed(() => isK8sAtLeast124(props.clusterVersion));

const hintText = computed(() =>
  isNewer.value
    ? 'K8s 1.24+ 不再自动为 SA 创建 token Secret。如需在 Kuboard 内使用该 SA 的 token，请进入编辑页创建长效 token Secret'
    : '当前集群（K8s < 1.24）会为每个 SA 自动创建 token Secret 并填充到此处，此字段通常无需手动维护。',
);
</script>

<template>
  <div class="kb-expand-panel sa-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="自动挂载 Token">
        <el-tag
          class="text-mono"
          effect="dark"
          size="small"
          :type="autoMount ? 'primary' : 'warning'"
        >
          {{ autoMount ? '自动挂载' : '禁止挂载' }}
        </el-tag>
      </ExpandField>
      <ExpandField label="引用的 Secret" mono>
        {{ secretNames.length }}
      </ExpandField>
      <ExpandField label="镜像拉取 Secret" mono>
        {{ imagePullSecretNames.length }}
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="引用的 Secret">
      <template #icon><PanelIcon name="key" /></template>
      <div v-if="secretNames.length > 0" class="sa-name-list">
        <el-tag
          v-for="name in secretNames"
          :key="name"
          class="text-mono sa-name-tag"
          effect="plain"
          size="small"
          type="info"
        >
          {{ name }}
        </el-tag>
      </div>
      <el-empty v-else description="无引用的 Secret" :image-size="48" />
      <el-alert
        v-if="secretNames.length === 0"
        class="mt8"
        :closable="false"
        :show-icon="false"
        :title="hintText"
        type="info"
      />
    </ExpandCard>

    <ExpandCard plain title="镜像拉取 Secret">
      <template #icon><PanelIcon name="coins" /></template>
      <div v-if="imagePullSecretNames.length > 0" class="sa-name-list">
        <el-tag
          v-for="name in imagePullSecretNames"
          :key="name"
          class="text-mono sa-name-tag"
          effect="plain"
          size="small"
          type="warning"
        >
          {{ name }}
        </el-tag>
      </div>
      <el-empty v-else description="无镜像拉取 Secret" :image-size="48" />
    </ExpandCard>

    <ExpandCard plain title="标签">
      <template #icon><PanelIcon name="discount" /></template>
      <div v-if="labelChips.length > 0" class="sa-name-list">
        <el-tag
          v-for="label in labelChips"
          :key="label"
          class="text-mono sa-name-tag"
          effect="plain"
          size="small"
          type="primary"
        >
          {{ label }}
        </el-tag>
      </div>
      <el-empty v-else description="无标签" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.sa-name-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.sa-name-tag {
  margin: 0;
}

.mt8 {
  margin-top: 8px;
}
</style>
