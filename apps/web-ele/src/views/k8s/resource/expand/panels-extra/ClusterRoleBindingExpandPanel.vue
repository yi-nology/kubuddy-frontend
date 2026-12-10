<script setup lang="ts">
import type { PanelProps } from '../panels/helpers';

/**
 * ClusterRoleBinding 行展开面板（原版 ClusterRoleBindingExpandedRow-CMDl-Dq1.js，
 * 面板 class crb-expand-panel）。
 *
 * 区块：概览（绑定角色 / 作用范围 / 主体数 / 安全评估）/ 主体明细（3 列表格）。
 * ⚠️ 原版组件里的 headBanner（K8s 原生 RBAC 告警）不在展开行里，这里不做。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  rawOf,
  roleBindingRisk,
  roleBindingRoleRef,
  roleBindingSubjects,
} from '../panels/helpers';
import PanelIcon from '../panels/PanelIcon.vue';

defineOptions({ name: 'ClusterRoleBindingExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const CLUSTER_SCOPE_WARNING =
  'ClusterRoleBinding 绑定集群角色，权限作用于整个集群，建议最小化绑定范围';

/** 主体 kind ⇒ tag 类型 + 中文（原版组件内联映射）。 */
const SUBJECT_KINDS: Record<string, { label: string; tone: string }> = {
  User: { label: '用户', tone: 'primary' },
  Group: { label: '用户组', tone: 'success' },
  ServiceAccount: { label: '服务账号', tone: 'warning' },
};

const roleRef = computed(() => roleBindingRoleRef(raw.value));
const roleKind = computed(() => roleRef.value?.kind || '');
const roleName = computed(() => roleRef.value?.name || '');
const isClusterRole = computed(() => roleKind.value === 'ClusterRole');
const subjects = computed(() => roleBindingSubjects(raw.value));
const risk = computed(() => roleBindingRisk(raw.value));

const riskTone = computed(() => {
  if (risk.value === 'anonymous') return 'danger';
  if (risk.value === 'authenticated') return 'warning';
  return 'success';
});
const riskText = computed(() => {
  if (risk.value === 'anonymous') return '匿名可访问';
  if (risk.value === 'authenticated') return '全员认证可访问';
  return '正常';
});
const riskTip = computed(() => {
  if (risk.value === 'anonymous') {
    return '包含 system:anonymous / system:unauthenticated 主体，允许匿名或未认证用户访问，风险极高，建议移除';
  }
  if (risk.value === 'authenticated') {
    return '包含 system:authenticated 主体，允许集群内所有已认证用户访问，建议收敛为明确的主体清单';
  }
  return '';
});

function subjectTone(kind: string): string {
  return SUBJECT_KINDS[kind]?.tone ?? 'info';
}
function subjectText(kind: string): string {
  return SUBJECT_KINDS[kind]?.label ?? kind;
}
</script>

<template>
  <div class="kb-expand-panel crb-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="user" /></template>
      <ExpandField label="绑定角色">
        <el-tooltip
          v-if="isClusterRole"
          :content="CLUSTER_SCOPE_WARNING"
          effect="light"
          placement="top"
        >
          <span class="crb-role-ref">
            <el-tag
              class="text-mono crb-kind-tag"
              effect="dark"
              size="small"
              type="warning"
            >
              {{ roleKind }}
            </el-tag>
            <span class="text-mono">{{ roleName || '-' }}</span>
          </span>
        </el-tooltip>
        <span v-else class="crb-role-ref">
          <el-tag
            class="text-mono crb-kind-tag"
            effect="dark"
            size="small"
            type="primary"
          >
            {{ roleKind || '-' }}
          </el-tag>
          <span class="text-mono">{{ roleName || '-' }}</span>
        </span>
      </ExpandField>
      <ExpandField label="作用范围">
        <el-tag
          class="text-mono expand-strategy-tag"
          effect="plain"
          size="small"
          type="warning"
        >
          集群级
        </el-tag>
      </ExpandField>
      <ExpandField label="主体数" mono>
        共 {{ subjects.length }} 个主体
      </ExpandField>
      <ExpandField label="安全评估">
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

    <ExpandCard plain title="主体明细">
      <template #icon><PanelIcon name="list" /></template>
      <el-table
        v-if="subjects.length > 0"
        :data="subjects"
        border
        class="crb-subjects-table"
        size="small"
      >
        <el-table-column label="类型" width="160">
          <template #default="{ row }">
            <el-tag
              class="text-mono"
              effect="plain"
              size="small"
              :type="subjectTone(row.kind)"
            >
              {{ subjectText(row.kind) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="名称空间" min-width="120">
          <template #default="{ row }">
            <span class="text-mono">{{ row.namespace || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="名称" min-width="220">
          <template #default="{ row }">
            <span class="text-mono">{{ row.name || '-' }}</span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else description="无主体" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.crb-role-ref {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  min-width: 0;
}

.crb-kind-tag {
  flex-shrink: 0;
  width: fit-content;
}
</style>
