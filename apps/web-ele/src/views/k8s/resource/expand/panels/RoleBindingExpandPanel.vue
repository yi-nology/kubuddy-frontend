<script setup lang="ts">
/**
 * RoleBinding 行展开面板（原版 RoleBindingExpandedRow-DrI_BEx-.js，
 * 面板 class `rb-expand-panel`）。
 *
 * 区块：概览 / 主体明细（规格 §18）。
 * ⚠️ 主体 / roleRef 是**扁平化**的（raw.subjects / raw.roleRef），取值走 helpers 回落。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import {
  type PanelProps,
  rawOf,
  roleBindingRisk,
  roleBindingRoleRef,
  roleBindingSubjects,
} from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'RoleBindingExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const namespace = computed(() => raw.value?.metadata?.namespace ?? '');
const roleRef = computed(() => roleBindingRoleRef(raw.value));
const roleKind = computed(() => roleRef.value?.kind ?? '');
const roleName = computed(() => roleRef.value?.name ?? '');
const subjects = computed(() => roleBindingSubjects(raw.value));
const risk = computed(() => roleBindingRisk(raw.value));

const roleKindTone = computed(() =>
  roleKind.value === 'ClusterRole' ? 'warning' : 'primary',
);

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

/** 主体 kind ⇒ 标签色与中文名。 */
function subjectTone(kind: string): string {
  if (kind === 'User') return 'primary';
  if (kind === 'Group') return 'success';
  if (kind === 'ServiceAccount') return 'warning';
  return 'info';
}
function subjectText(kind: string): string {
  if (kind === 'User') return '用户';
  if (kind === 'Group') return '用户组';
  if (kind === 'ServiceAccount') return '服务账号';
  return kind;
}
</script>

<template>
  <div class="kb-expand-panel rb-expand-panel">
    <ExpandCard body-class="expand-card-body--2col" title="概览">
      <template #icon><PanelIcon name="user" /></template>
      <ExpandField label="名称空间" mono>{{ namespace || '-' }}</ExpandField>
      <ExpandField label="绑定角色">
        <el-tooltip
          v-if="roleKind === 'ClusterRole'"
          content="绑定的是 ClusterRole（集群角色），被绑定的权限可能超出当前命名空间"
          effect="light"
          placement="top"
        >
          <span class="rb-role-ref">
            <el-tag
              class="text-mono rb-kind-tag"
              effect="dark"
              size="small"
              :type="roleKindTone"
            >
              {{ roleKind }}
            </el-tag>
            <span class="text-mono">{{ roleName || '-' }}</span>
          </span>
        </el-tooltip>
        <span v-else class="rb-role-ref">
          <el-tag
            class="text-mono rb-kind-tag"
            effect="dark"
            size="small"
            :type="roleKindTone"
          >
            {{ roleKind }}
          </el-tag>
          <span class="text-mono">{{ roleName || '-' }}</span>
        </span>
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
    </ExpandCard>

    <ExpandCard plain title="主体明细">
      <template #icon><PanelIcon name="list" /></template>
      <el-table v-if="subjects.length > 0" :data="subjects" border size="small">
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
.rb-role-ref {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}

.rb-kind-tag {
  margin: 0;
}
</style>
