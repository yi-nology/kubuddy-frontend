<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Ingress 行展开面板（原版内联在 index-FEyO-tdh.js，面板 class `ing-expand-panel`）。
 *
 * 区块：路由规则 / TLS 配置（规格 §16）。
 * ⚠️ 展开区**不截断** hosts / paths（原版列表列才做 slice(0,3) 截断）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  ingressAddresses,
  ingressBackend,
  ingressPaths,
  ingressPathTypeTone,
  ingressRules,
  ingressTls,
  rawOf,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'IngressExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const rules = computed(() => ingressRules(raw.value));
const tlsList = computed(() => ingressTls(raw.value));
const defaultBackend = computed(() => raw.value?.spec?.defaultBackend);
const addresses = computed(() => ingressAddresses(raw.value));
</script>

<template>
  <div class="kb-expand-panel ing-expand-panel">
    <ExpandCard plain title="路由规则">
      <template #icon><PanelIcon name="guide" /></template>
      <div v-if="rules.length > 0">
        <div v-for="(rule, index) in rules" :key="index" class="ing-rule-block">
          <div class="ing-rule-host">
            <el-tag effect="plain" size="small" type="primary">
              {{ rule.host || '全部主机' }}
            </el-tag>
          </div>
          <el-table :data="ingressPaths(rule)" border size="small">
            <el-table-column label="路径" min-width="160">
              <template #default="{ row }">
                <span class="text-mono">{{ row.path }}</span>
              </template>
            </el-table-column>
            <el-table-column label="PathType" width="120">
              <template #default="{ row }">
                <el-tag
                  effect="plain"
                  size="small"
                  :type="ingressPathTypeTone(row.pathType)"
                >
                  {{ row.pathType || '-' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="后端" min-width="160">
              <template #default="{ row }">
                <span class="text-mono">{{ row.backend }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>
      <el-empty v-else description="无路由规则" :image-size="48" />
    </ExpandCard>

    <ExpandCard title="TLS 配置">
      <template #icon><PanelIcon name="lock" /></template>
      <ExpandField label="TLS">
        <div v-if="tlsList.length > 0">
          <div
            v-for="(item, index) in tlsList"
            :key="index"
            class="ing-tls-item"
          >
            <el-tag v-for="host in item.hosts ?? []" :key="host" size="small">
              {{ host }}
            </el-tag>
            <span v-if="item.secretName" class="text-mono">
              {{ item.secretName }}
            </span>
          </div>
        </div>
        <template v-else>-</template>
      </ExpandField>
      <ExpandField label="默认后端">
        <span v-if="defaultBackend" class="text-mono">
          {{ ingressBackend(defaultBackend) }}
        </span>
        <template v-else>-</template>
      </ExpandField>
      <ExpandField label="入口地址">
        <template v-if="addresses.length > 0">
          <div
            v-for="(item, index) in addresses"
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
.ing-rule-block {
  margin-bottom: 12px;
}

.ing-rule-host {
  margin-bottom: 6px;
}

.ing-tls-item {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
</style>
