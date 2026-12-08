<script setup lang="ts">
/**
 * Role（K8s 原生）行展开面板（原版 RoleExpandedRow-BxKiRVcd.js，
 * 面板 class `role-expand-panel`）。
 *
 * 区块：概览 / 规则明细（规格 §19）。
 * ⚠️ 规则数据是**扁平化**的（raw.rules），取值走 helpers.roleRules（先扁平后回落 spec）。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  type PanelProps,
  rawOf,
  roleRisk,
  roleRules,
  sortVerbs,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'RoleExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const namespace = computed(() => raw.value?.metadata?.namespace ?? '');
const createdAt = computed(() => raw.value?.metadata?.creationTimestamp ?? '');
const rules = computed(() => roleRules(raw.value));
const risk = computed(() => roleRisk(raw.value));

const riskTone = computed(() => {
  if (risk.value === 'wildcard') return 'danger';
  if (risk.value === 'many') return 'warning';
  return 'success';
});
const riskText = computed(() => {
  if (risk.value === 'wildcard') return '含通配符';
  if (risk.value === 'many') return '规则较多';
  return '正常';
});
const riskTip = computed(() => {
  if (risk.value === 'wildcard') {
    return '包含 * 通配符权限，权限范围过大，建议遵循最小权限原则拆分';
  }
  if (risk.value === 'many') {
    return `规则较多（共 ${rules.value.length} 条），建议核查是否满足最小权限原则`;
  }
  return '';
});
</script>

<template>
  <div class="kb-expand-panel role-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="user" /></template>
      <ExpandField label="名称空间" mono>{{ namespace || '-' }}</ExpandField>
      <ExpandField label="规则数" mono>
        共 {{ rules.length }} 条规则
      </ExpandField>
      <ExpandField label="风险评估">
        <el-tooltip
          v-if="risk !== 'normal'"
          :content="riskTip"
          effect="light"
          placement="top"
        >
          <el-tag
            class="text-mono"
            effect="dark"
            size="small"
            :type="riskTone"
          >
            {{ riskText }}
          </el-tag>
        </el-tooltip>
        <el-tag
          v-else
          class="text-mono"
          effect="dark"
          size="small"
          :type="riskTone"
        >
          {{ riskText }}
        </el-tag>
      </ExpandField>
      <ExpandField label="创建时间" mono>{{ createdAt || '-' }}</ExpandField>
    </ExpandCard>

    <ExpandCard plain title="规则明细">
      <template #icon><PanelIcon name="list" /></template>
      <el-table v-if="rules.length > 0" :data="rules" border size="small">
        <el-table-column label="API 组" min-width="110">
          <template #default="{ row }">
            <span class="text-mono">
              {{ (row.apiGroups || []).join(', ') || '-' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="资源" min-width="150">
          <template #default="{ row }">
            <span class="text-mono">
              {{ (row.resources || []).join(', ') || '-' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="操作" min-width="140">
          <template #default="{ row }">
            <span class="text-mono">
              {{ sortVerbs(row.verbs || []).join(', ') || '-' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="资源名称" min-width="130">
          <template #default="{ row }">
            <span class="text-mono">
              {{ (row.resourceNames || []).join(', ') || '-' }}
            </span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="无规则" :image-size="48" />
    </ExpandCard>
  </div>
</template>
