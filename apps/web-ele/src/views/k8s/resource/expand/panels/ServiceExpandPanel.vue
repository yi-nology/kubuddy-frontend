<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Service 行展开面板（原版内联在 index-82IdvAw6.js，面板 class `svc-expand-panel`）。
 *
 * 区块：端口明细 / 概览（规格 §9）。
 * ⚠️ 「访问」按钮：原版还要求当前用户有 services/proxy 的 get 权限，
 *    **本轮未做权限判断**（规格 §9 那条门控留待后续）⇒ TCP 端口一律给入口，
 *    点击只 emit('proxy')，由列表页接现成的服务代理弹窗。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  rawOf,
  serviceLoadBalancer,
  servicePorts,
  serviceSelectorList,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'ServiceExpandPanel' });

const props = defineProps<PanelProps>();

const emit = defineEmits<{
  proxy: [payload: { port?: number; row?: any }];
}>();

const raw = computed(() => rawOf(props.row));

const ports = computed(() => servicePorts(raw.value));
const selectorList = computed(() => serviceSelectorList(raw.value));
const loadBalancer = computed(() => serviceLoadBalancer(raw.value));

const isExternalName = computed(() => raw.value?.spec?.type === 'ExternalName');

/** 「访问」按钮 ⇒ 交给列表页的服务代理弹窗。 */
function onAccess(row: any) {
  emit('proxy', { port: Number(row?.port), row: props.row });
}
</script>

<template>
  <div class="kb-expand-panel svc-expand-panel">
    <ExpandCard plain title="端口明细" variant="table">
      <template #icon><PanelIcon name="connection" /></template>
      <el-table
        :data="ports"
        :show-header="ports.length > 0"
        border
        size="small"
      >
        <el-table-column label="Name" min-width="100" prop="name" />
        <el-table-column label="Protocol" prop="protocol" width="90" />
        <el-table-column label="Port" prop="port" width="90" />
        <el-table-column label="NodePort" prop="nodePort" width="100" />
        <el-table-column label="TargetPort" prop="targetPort" width="110" />
        <el-table-column label="访问" width="90">
          <template #default="{ row }">
            <el-button
              v-if="row.protocol === 'TCP'"
              link
              type="success"
              @click="onAccess(row)"
            >
              访问
            </el-button>
            <span v-else class="text-mono">-</span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty
        v-if="ports.length === 0"
        description="暂无端口"
        :image-size="48"
      />
    </ExpandCard>

    <ExpandCard title="概览">
      <template #icon><PanelIcon name="setup" /></template>
      <ExpandField label="选择器">
        <template v-if="selectorList.length > 0">
          <el-tag
            v-for="item in selectorList"
            :key="item"
            class="svc-ov-tag"
            size="small"
            type="primary"
          >
            {{ item }}
          </el-tag>
        </template>
        <template v-else>-</template>
      </ExpandField>
      <ExpandField v-if="isExternalName" label="外部名称" mono>
        {{ raw.spec?.externalName || '-' }}
      </ExpandField>
      <ExpandField label="负载均衡入口">
        <template v-if="loadBalancer.length > 0">
          <div
            v-for="(item, index) in loadBalancer"
            :key="index"
            class="text-mono"
          >
            {{ item }}
          </div>
        </template>
        <template v-else>-</template>
      </ExpandField>
    </ExpandCard>
  </div>
</template>

<style scoped>
.svc-ov-tag {
  margin: 0 4px 2px 0;
}
</style>
