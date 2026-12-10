<script setup lang="ts">
import type { PanelProps } from '../panels/helpers';

/**
 * PersistentVolume 行展开面板（原版 PvExpandedRow-CPbWVn4U.js，面板 class pv-expand-panel）。
 *
 * 区块：概览（7 个字段，2 列）/ 访问模式（chip 列表，空态 el-empty）。
 * ⚠️ 原版第二张卡的内容直接渲染在 el-card__body 里（没有 expand-card-body 包裹）⇒ plain。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { rawOf } from '../panels/helpers';
import PanelIcon from '../panels/PanelIcon.vue';

defineOptions({ name: 'PersistentVolumeExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

/** 卷源类型候选（原版按此顺序取第一个命中的 spec 键）。 */
const VOLUME_SOURCE_KEYS = [
  'hostPath',
  'nfs',
  'local',
  'csi',
  'iscsi',
  'rbd',
  'fc',
  'glusterfs',
  'cephfs',
];

const phase = computed(() => raw.value?.status?.phase || '');

const phaseText = computed(() => {
  switch (phase.value) {
    case 'Available': {
      return '可用';
    }
    case 'Bound': {
      return '已绑定';
    }
    case 'Failed': {
      return '失败';
    }
    case 'Pending': {
      return '等待中';
    }
    case 'Released': {
      return '已释放';
    }
    case 'Reserved': {
      return '已保留';
    }
    default: {
      return phase.value || '-';
    }
  }
});

const phaseTone = computed(() => {
  switch (phase.value) {
    case 'Available': {
      return 'primary';
    }
    case 'Bound': {
      return 'success';
    }
    case 'Failed': {
      return 'danger';
    }
    case 'Released': {
      return 'warning';
    }
    default: {
      return 'info';
    }
  }
});

const storageClass = computed(() => raw.value?.spec?.storageClassName || '');
const reclaimPolicy = computed(
  () => raw.value?.spec?.persistentVolumeReclaimPolicy || '',
);
const capacity = computed(() => raw.value?.spec?.capacity?.storage || '');

const volumeModeText = computed(() => {
  const mode = raw.value?.spec?.volumeMode;
  if (mode === 'Block') return '存储块';
  if (mode === 'Filesystem') return '文件系统';
  return '';
});

const volumeSource = computed(() => {
  const spec = raw.value?.spec;
  if (!spec) return '';
  for (const key of VOLUME_SOURCE_KEYS) {
    if (spec[key] !== undefined) return key;
  }
  return '';
});

const accessModes = computed(() =>
  Array.isArray(raw.value?.spec?.accessModes) ? raw.value.spec.accessModes : [],
);

const claimRef = computed(() => {
  const claim = raw.value?.spec?.claimRef;
  if (!claim || !claim.name) return null;
  return { namespace: claim.namespace || '', name: String(claim.name) };
});

const claimText = computed(() => {
  if (!claimRef.value) return '';
  return `${claimRef.value.namespace || '(default)'}/${claimRef.value.name}`;
});
</script>

<template>
  <div class="kb-expand-panel pv-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="状态">
        <el-tag
          class="text-mono expand-strategy-tag"
          effect="dark"
          size="small"
          :type="phaseTone"
        >
          {{ phaseText }}
        </el-tag>
      </ExpandField>
      <ExpandField label="存储类" mono>{{ storageClass || '-' }}</ExpandField>
      <ExpandField label="存储卷类型" mono>
        {{ volumeModeText || '-' }}
      </ExpandField>
      <ExpandField label="回收策略" mono>
        {{ reclaimPolicy || '-' }}
      </ExpandField>
      <ExpandField label="卷源类型" mono>{{ volumeSource || '-' }}</ExpandField>
      <ExpandField label="容量" mono>{{ capacity || '-' }}</ExpandField>
      <ExpandField full label="绑定到 PVC" mono>
        <el-tag
          v-if="claimRef"
          class="text-mono pv-claim-tag"
          effect="plain"
          size="small"
          type="success"
        >
          {{ claimText }}
        </el-tag>
        <span v-else class="text-color-secondary">未绑定</span>
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="访问模式">
      <template #icon><PanelIcon name="discount" /></template>
      <div v-if="accessModes.length > 0" class="pv-modes">
        <el-tag
          v-for="mode in accessModes"
          :key="mode"
          class="text-mono pv-mode-tag"
          effect="plain"
          size="small"
          type="primary"
        >
          {{ mode }}
        </el-tag>
      </div>
      <el-empty v-else description="访问模式" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.pv-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pv-mode-tag,
.pv-claim-tag {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
