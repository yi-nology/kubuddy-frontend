<script setup lang="ts">
/**
 * NetworkPolicy 行展开面板（原版 NetworkPolicyExpandedRow-CySDxuPh.js，
 * 面板 class `np-expand-panel`）。
 *
 * 区块：概览 / 入站规则 / 出站规则（规格 §17）。
 * ⚠️ spec.policyTypes 缺省时按 ["Ingress"] 处理；peer 归一见 helpers.normalizePeer。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  npAllowedPorts,
  npEgressRules,
  npIngressRules,
  npPolicyTypes,
  npSelectorDetail,
  npSelectorIsAll,
  type PanelProps,
  rawOf,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'NetworkPolicyExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const policyTypes = computed(() => npPolicyTypes(raw.value));
const hasIngress = computed(() => policyTypes.value.includes('Ingress'));
const hasEgress = computed(() => policyTypes.value.includes('Egress'));

const policyTypeText = computed(() => {
  if (hasIngress.value && hasEgress.value) return '双向';
  if (hasIngress.value) return '入站';
  if (hasEgress.value) return '出站';
  return '-';
});
const policyTypeTone = computed(() =>
  hasEgress.value && !hasIngress.value ? 'warning' : 'primary',
);

const selectorAll = computed(() => npSelectorIsAll(raw.value));
const selectorDetail = computed(() => npSelectorDetail(raw.value));

const ingressRules = computed(() => npIngressRules(raw.value));
const egressRules = computed(() => npEgressRules(raw.value));
const allowedPorts = computed(() => npAllowedPorts(raw.value));
</script>

<template>
  <div class="kb-expand-panel np-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="chart" /></template>
      <ExpandField label="策略类型">
        <el-tag
          class="text-mono"
          effect="dark"
          size="small"
          :type="policyTypeTone"
        >
          {{ policyTypeText }}
        </el-tag>
      </ExpandField>
      <ExpandField full label="容器组选择器">
        <span v-if="selectorAll" class="text-mono">全部容器组</span>
        <span v-else-if="selectorDetail.length > 0" class="text-mono">
          {{ selectorDetail.join(', ') }}
        </span>
        <template v-else>-</template>
      </ExpandField>
      <ExpandField label="入站规则" mono>{{ ingressRules.length }}</ExpandField>
      <ExpandField label="出站规则" mono>{{ egressRules.length }}</ExpandField>
      <ExpandField label="允许的端口" mono>{{ allowedPorts.length }}</ExpandField>
    </ExpandCard>

    <ExpandCard plain title="入站规则">
      <template #icon><PanelIcon name="menu" /></template>
      <div v-if="ingressRules.length > 0" class="np-rules">
        <div
          v-for="(rule, index) in ingressRules"
          :key="index"
          class="np-rule"
        >
          <div class="np-rule-title">规则 #{{ index + 1 }}</div>
          <div class="np-rule-row">
            <span class="np-rule-label">来源</span>
            <template v-if="rule.peers.length > 0">
              <el-tag
                v-for="peer in rule.peers"
                :key="peer"
                class="text-mono np-chip"
                effect="plain"
                size="small"
                type="info"
              >
                {{ peer }}
              </el-tag>
            </template>
            <el-tag
              v-else
              class="np-chip"
              effect="plain"
              size="small"
              type="success"
            >
              任意来源
            </el-tag>
          </div>
          <div class="np-rule-row">
            <span class="np-rule-label">端口</span>
            <template v-if="rule.ports.length > 0">
              <el-tag
                v-for="port in rule.ports"
                :key="port"
                class="text-mono np-chip"
                effect="plain"
                size="small"
                type="warning"
              >
                {{ port }}
              </el-tag>
            </template>
            <span v-else class="np-muted">-</span>
          </div>
        </div>
      </div>
      <el-empty v-else description="无入站规则" :image-size="48" />
    </ExpandCard>

    <ExpandCard plain title="出站规则">
      <template #icon><PanelIcon name="lock" /></template>
      <div v-if="egressRules.length > 0" class="np-rules">
        <div
          v-for="(rule, index) in egressRules"
          :key="index"
          class="np-rule"
        >
          <div class="np-rule-title">规则 #{{ index + 1 }}</div>
          <div class="np-rule-row">
            <span class="np-rule-label">目标</span>
            <template v-if="rule.peers.length > 0">
              <el-tag
                v-for="peer in rule.peers"
                :key="peer"
                class="text-mono np-chip"
                effect="plain"
                size="small"
                type="info"
              >
                {{ peer }}
              </el-tag>
            </template>
            <el-tag
              v-else
              class="np-chip"
              effect="plain"
              size="small"
              type="success"
            >
              任意目标
            </el-tag>
          </div>
          <div class="np-rule-row">
            <span class="np-rule-label">端口</span>
            <template v-if="rule.ports.length > 0">
              <el-tag
                v-for="port in rule.ports"
                :key="port"
                class="text-mono np-chip"
                effect="plain"
                size="small"
                type="warning"
              >
                {{ port }}
              </el-tag>
            </template>
            <span v-else class="np-muted">-</span>
          </div>
        </div>
      </div>
      <el-empty v-else description="无出站规则" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.np-rules {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.np-rule-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.np-rule-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-top: 4px;
}

.np-rule-label {
  flex: 0 0 32px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.np-chip {
  margin: 0;
}

.np-muted {
  color: var(--el-text-color-secondary);
}
</style>
