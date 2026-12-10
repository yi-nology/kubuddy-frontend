<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Node 行展开面板（原版内联在 index-DSCu8BNq.js，面板 class `node-expand-panel`）。
 *
 * 区块：系统信息 / 节点配置（规格 §6）。
 * ⚠️ 节点的条件与容量**不在**展开行里（原版把它们做成了列表列）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { rawOf } from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'NodeExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const nodeInfo = computed(() => raw.value?.status?.nodeInfo ?? {});

const taints = computed(() => {
  const list = raw.value?.spec?.taints;
  return Array.isArray(list) ? list : [];
});
</script>

<template>
  <div class="kb-expand-panel node-expand-panel">
    <ExpandCard title="系统信息">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="操作系统镜像" mono>
        {{ nodeInfo.osImage || '-' }}
      </ExpandField>
      <ExpandField label="内核版本" mono>
        {{ nodeInfo.kernelVersion || '-' }}
      </ExpandField>
      <ExpandField label="容器运行时" mono>
        {{ nodeInfo.containerRuntimeVersion || '-' }}
      </ExpandField>
      <ExpandField label="体系架构" mono>
        {{ nodeInfo.architecture || '-' }}
      </ExpandField>
    </ExpandCard>

    <ExpandCard title="节点配置">
      <template #icon><PanelIcon name="setup" /></template>
      <ExpandField label="Pod 网段" mono>
        {{ raw.spec?.podCIDR || '-' }}
      </ExpandField>
      <ExpandField label="提供者 ID" mono>
        {{ raw.spec?.providerID || '-' }}
      </ExpandField>
      <ExpandField label="KubeProxy 版本" mono>
        {{ nodeInfo.kubeProxyVersion || '-' }}
      </ExpandField>
      <ExpandField label="污点">
        <template v-if="taints.length > 0">
          <el-tag
            v-for="(taint, index) in taints"
            :key="index"
            class="kb-taint-tag"
            size="small"
            type="warning"
          >
            {{ taint.key }}={{ taint.value }}:{{ taint.effect }}
          </el-tag>
        </template>
        <template v-else>-</template>
      </ExpandField>
    </ExpandCard>
  </div>
</template>

<style scoped>
.kb-taint-tag {
  margin: 0 4px 2px 0;
}
</style>
