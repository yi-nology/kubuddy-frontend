<script setup lang="ts">
import type { PanelProps } from '../panels/helpers';

/**
 * ClusterRole 行展开面板（原版 ClusterRoleExpandedRow-BjJupjM2.js，面板 class cr-expand-panel）。
 *
 * 区块：概览（聚合规则 / 规则数 / 非资源 URL / 风险评估）/ 规则明细（5 列表格）。
 * ⚠️ 原版组件里还有页面顶部的 headBanner（K8s 原生 RBAC 告警），不在展开行里，这里不做。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { rawOf, roleRisk, roleRules, sortVerbs } from '../panels/helpers';
import PanelIcon from '../panels/PanelIcon.vue';

defineOptions({ name: 'ClusterRoleExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const rules = computed(() => roleRules(raw.value));
const risk = computed(() => roleRisk(raw.value));

const aggregationRule = computed(() => {
  const value = raw.value?.aggregationRule ?? raw.value?.spec?.aggregationRule;
  if (
    !value ||
    !Array.isArray(value.clusterRoleSelectors) ||
    value.clusterRoleSelectors.length === 0
  ) {
    return null;
  }
  return value;
});

/** 聚合选择器摘要（原版：matchLabels ⇒ k=v；matchExpressions ⇒ key operator (values)）。 */
const aggregationText = computed(() => {
  const rule = aggregationRule.value;
  if (!rule) return '';
  const parts: string[] = [];
  for (const selector of rule.clusterRoleSelectors ?? []) {
    if (selector?.matchLabels) {
      for (const [key, value] of Object.entries(selector.matchLabels)) {
        parts.push(`${key}=${value}`);
      }
    }
    for (const expression of selector?.matchExpressions ?? []) {
      const values = Array.isArray(expression?.values)
        ? expression.values.join(',')
        : '';
      parts.push(
        `${expression.key} ${
          expression.operator
        }${values ? ` (${values})` : ''}`,
      );
    }
  }
  if (parts.length === 0) return '';
  if (parts.length <= 3) return parts.join(', ');
  return `${parts.slice(0, 3).join(', ')} +${parts.length - 3}`;
});

const nonResourceUrls = computed(() => {
  const set = new Set<string>();
  for (const rule of rules.value) {
    const urls = rule?.nonResourceURLs;
    if (Array.isArray(urls)) {
      for (const url of urls) set.add(url);
    }
  }
  return [...set].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
});

const nonResourceText = computed(() => {
  const urls = nonResourceUrls.value;
  if (urls.length === 0) return '';
  if (urls.length <= 3) return urls.join(', ');
  return `${urls.slice(0, 3).join(', ')} +${urls.length - 3}`;
});

const nonResourceTip = computed(
  () =>
    `包含 ${
      nonResourceUrls.value.length
    } 条非资源 URL 权限（如 /healthz、/version 等集群级端点）`,
);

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
    return `规则较多（共 ${
      rules.value.length
    } 条），建议核查是否满足最小权限原则`;
  }
  return '';
});
</script>

<template>
  <div class="kb-expand-panel cr-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="user" /></template>
      <ExpandField label="聚合规则">
        <el-tooltip
          v-if="aggregationRule"
          :content="aggregationText"
          effect="light"
          placement="top"
        >
          <span class="cr-aggregation">
            <el-tag
              class="text-mono expand-strategy-tag"
              effect="dark"
              size="small"
              type="info"
            >
              聚合
            </el-tag>
            <span class="cr-aggregation-selector text-mono">
              {{ aggregationText }}
            </span>
          </span>
        </el-tooltip>
        <span v-else class="text-color-secondary">非聚合角色</span>
      </ExpandField>
      <ExpandField label="规则数" mono>
        共 {{ rules.length }} 条规则
      </ExpandField>
      <ExpandField label="非资源 URL">
        <el-tooltip
          v-if="nonResourceUrls.length > 0"
          :content="nonResourceTip"
          effect="light"
          placement="top"
        >
          <span class="text-mono">{{ nonResourceText || '-' }}</span>
        </el-tooltip>
        <span v-else class="text-mono text-color-secondary">无</span>
      </ExpandField>
      <ExpandField label="风险评估">
        <el-tooltip
          v-if="risk !== 'normal'"
          :content="riskTip"
          effect="light"
          placement="top"
        >
          <el-tag
            class="text-mono expand-strategy-tag"
            effect="dark"
            size="small"
            :type="riskTone"
          >
            {{ riskText }}
          </el-tag>
        </el-tooltip>
        <el-tag
          v-else
          class="text-mono expand-strategy-tag"
          effect="dark"
          size="small"
          :type="riskTone"
        >
          {{ riskText }}
        </el-tag>
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="规则明细">
      <template #icon><PanelIcon name="list" /></template>
      <el-table
        v-if="rules.length > 0"
        :data="rules"
        border
        class="cr-rules-table"
        size="small"
      >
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
        <el-table-column label="操作" min-width="130">
          <template #default="{ row }">
            <span class="text-mono">
              {{ sortVerbs(row.verbs || []).join(', ') || '-' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="资源名称" min-width="120">
          <template #default="{ row }">
            <span class="text-mono">
              {{ (row.resourceNames || []).join(', ') || '-' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="非资源 URL" min-width="150">
          <template #default="{ row }">
            <span class="text-mono">
              {{ (row.nonResourceURLs || []).join(', ') || '-' }}
            </span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="无规则" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.cr-aggregation {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  min-width: 0;
}

.cr-aggregation-selector {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}
</style>
