<script setup lang="ts">
/**
 * 变更计划审批对话框（对齐上游 v4.3.7.1 的 TaskApproveDialog）。
 *
 * 覆盖上游的四个写端点（后端已具备）：
 *   POST   .../change-plans/{planId}/approve   （全部批准 / 部分批准）
 *   POST   .../change-plans/{planId}/reject    （带拒绝原因）
 *   DELETE .../change-plans/{planId}           （删除）
 *   POST   .../change-plans/{planId}/rollback  （回滚已应用的步骤）
 *
 * ⚠️ 这组接口**无信封**：成功返回 { success, planId, approvalToken, status, plan }，
 *    失败返回 { success:false, message }（HTTP 仍是 200）⇒ 必须自己判 success。
 */
import type { ChangePlan, ChangePlanStep } from '#/api/core/change-plan';

import { computed, ref, watch } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  approveChangePlan,
  deleteChangePlan,
  getChangePlan,
  rejectChangePlan,
  rollbackChangePlan,
} from '#/api/core/change-plan';

defineOptions({ name: 'TaskApproveDialog' });

const props = defineProps<{
  modelValue: boolean;
  /** Plan ID。 */
  planId: string;
}>();

const emit = defineEmits<{
  /** 计划状态发生变化（父组件据此刷新列表）。 */
  changed: [];
  'update:modelValue': [boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

/** 计划状态 ⇒ 中文。 */
const STATUS_TEXT: Record<string, string> = {
  APPLIED: '已执行',
  APPROVED: '已批准',
  APPLYING: '执行中',
  CANCELED: '已取消',
  CREATED: '草稿中',
  EXPIRED: '已过期',
  FAILED: '已失败',
  PARTIAL_APPLIED: '部分已执行',
  PENDING: '待审批',
  REJECTED: '已拒绝',
};

/** 危险度 ⇒ 中文。 */
const DANGER_TEXT: Record<string, string> = {
  HIGH: '高风险',
  LOW: '低风险',
  MEDIUM: '中风险',
};

const loading = ref(false);
const submitting = ref(false);
const errorText = ref('');
const plan = ref<ChangePlan | null>(null);
const selectedStepIds = ref<string[]>([]);
const rejectReason = ref('');
const approvalToken = ref('');

const steps = computed<ChangePlanStep[]>(() => plan.value?.steps ?? []);
const status = computed(() => plan.value?.status ?? '');

/** 只有 PENDING 能审批。 */
const canApprove = computed(() => status.value === 'PENDING');
/** 只有 APPLIED / PARTIAL_APPLIED 能回滚。 */
const canRollback = computed(
  () => status.value === 'APPLIED' || status.value === 'PARTIAL_APPLIED',
);

/** 状态徽章颜色。 */
function statusType(s?: string): string {
  if (s === 'PENDING' || s === 'CREATED') return 'warning';
  if (s === 'APPROVED' || s === 'APPLYING') return 'info';
  if (s === 'APPLIED' || s === 'PARTIAL_APPLIED') return 'success';
  if (s === 'FAILED') return 'danger';
  return 'info';
}

/** 拉计划详情。 */
async function load() {
  if (!props.planId) return;
  loading.value = true;
  errorText.value = '';
  try {
    const res = await getChangePlan(props.planId);
    if (res?.success === false) {
      errorText.value = 'plan not found';
      plan.value = null;
      return;
    }
    plan.value = res?.plan ?? null;
    approvalToken.value = res?.plan?.approvalToken ?? '';
    selectedStepIds.value = [];
    rejectReason.value = '';
  } catch (error: any) {
    errorText.value = error?.message ?? String(error);
  } finally {
    loading.value = false;
  }
}

/** 全选 / 清空步骤。 */
function toggleAll(checked: boolean) {
  selectedStepIds.value = checked ? steps.value.map((s) => s.stepId ?? '') : [];
}

/** 单个步骤的勾选 / 取消。 */
function toggleStep(stepId: string, checked: boolean) {
  selectedStepIds.value = checked
    ? [...selectedStepIds.value, stepId]
    : selectedStepIds.value.filter((id) => id !== stepId);
}

/** 批准（stepIds 为空 = 全部批准；非空 = 部分批准）。 */
async function onApprove() {
  submitting.value = true;
  try {
    const res: any = await approveChangePlan(
      props.planId,
      selectedStepIds.value.length > 0 ? selectedStepIds.value : undefined,
    );
    if (res?.success === false) {
      ElMessage.error(res?.message || '审批失败');
      return;
    }
    approvalToken.value = res?.approvalToken ?? '';
    ElMessage.success('审批成功');
    emit('changed');
    await load();
  } catch (error: any) {
    ElMessage.error(`审批失败：${error?.message ?? String(error)}`);
  } finally {
    submitting.value = false;
  }
}

/** 拒绝（必须带原因）。 */
async function onReject() {
  if (!rejectReason.value.trim()) {
    ElMessage.warning('请说明拒绝该计划的原因');
    return;
  }
  submitting.value = true;
  try {
    const res: any = await rejectChangePlan(
      props.planId,
      rejectReason.value.trim(),
    );
    if (res?.success === false) {
      ElMessage.error(res?.message || '拒绝失败');
      return;
    }
    ElMessage.success('已拒绝');
    emit('changed');
    await load();
  } catch (error: any) {
    ElMessage.error(`拒绝失败：${error?.message ?? String(error)}`);
  } finally {
    submitting.value = false;
  }
}

/** 删除（不可恢复 ⇒ 二次确认）。 */
async function onDelete() {
  try {
    await ElMessageBox.confirm(
      `确定删除变更计划 ${props.planId}？删除后不可恢复。`,
      '删除变更计划',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  submitting.value = true;
  try {
    const res: any = await deleteChangePlan(props.planId);
    if (res?.success === false) {
      ElMessage.error(res?.message || '删除失败');
      return;
    }
    ElMessage.success('已删除');
    emit('changed');
    visible.value = false;
  } catch (error: any) {
    ElMessage.error(`删除失败：${error?.message ?? String(error)}`);
  } finally {
    submitting.value = false;
  }
}

/** 回滚已应用的步骤（仅回滚带 before 快照的步骤）。 */
async function onRollback() {
  try {
    await ElMessageBox.confirm(
      `确定将计划 ${props.planId} 中已应用的步骤回滚到应用前快照？仅携带 before 快照的步骤会被恢复。`,
      '回滚已应用的变更',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  submitting.value = true;
  try {
    const res: any = await rollbackChangePlan(props.planId);
    if (res?.success === false) {
      ElMessage.error(res?.message || '回滚失败');
      return;
    }
    ElMessage.success('已回滚');
    emit('changed');
    await load();
  } catch (error: any) {
    ElMessage.error(`回滚失败：${error?.message ?? String(error)}`);
  } finally {
    submitting.value = false;
  }
}

/** 复制审批 Token。 */
async function copyToken() {
  if (!approvalToken.value) return;
  try {
    await navigator.clipboard.writeText(approvalToken.value);
    ElMessage.success('已复制到剪贴板');
  } catch {
    ElMessage.error('复制失败');
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) load();
  },
);
</script>

<template>
  <el-dialog
    v-model="visible"
    title="审批变更计划"
    width="900px"
    :close-on-click-modal="false"
  >
    <div v-loading="loading" class="plan-dialog">
      <el-alert
        v-if="errorText"
        type="error"
        :closable="false"
        title="读取变更计划失败。"
        class="mb10"
      >
        {{ errorText }}
      </el-alert>

      <template v-if="plan">
        <el-descriptions :column="3" border size="small">
          <el-descriptions-item label="Plan ID">
            <span class="text-mono">{{ plan.planId }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag :type="statusType(plan.status)" effect="light">
              {{ STATUS_TEXT[plan.status || ''] || plan.status }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="危险度">
            <el-tag
              :type="plan.dangerLevel === 'HIGH' ? 'danger' : 'info'"
              effect="light"
            >
              {{
                DANGER_TEXT[plan.dangerLevel || ''] || plan.dangerLevel || '-'
              }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="Agent">
            {{ plan.clientName || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="创建时间">
            {{ plan.createdAt || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="过期时间">
            {{ plan.expiresAt || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="操作目的" :span="3">
            {{ plan.description || '-' }}
          </el-descriptions-item>
        </el-descriptions>

        <div class="plan-dialog__section">
          <div class="plan-dialog__label">
            步骤列表
            <span class="plan-dialog__meta">
              已选 {{ selectedStepIds.length }} / {{ steps.length }} 个步骤
            </span>
          </div>
          <el-table :data="steps" border stripe size="small">
            <el-table-column label="选择" width="70" align="center">
              <template #default="{ row }">
                <el-checkbox
                  :model-value="selectedStepIds.includes(row.stepId)"
                  :disabled="!canApprove"
                  @change="
                    (checked: boolean) => toggleStep(row.stepId, checked)
                  "
                />
              </template>
            </el-table-column>
            <el-table-column label="工具" prop="toolName" width="150" />
            <el-table-column
              label="说明"
              prop="description"
              min-width="200"
              show-overflow-tooltip
            />
            <el-table-column label="集群" prop="clusterId" width="160" />
            <el-table-column label="命名空间" prop="namespace" width="140" />
            <el-table-column label="资源" prop="resource" width="140" />
            <el-table-column label="状态" prop="status" width="120" />
          </el-table>
          <el-checkbox
            v-if="canApprove && steps.length > 0"
            class="plan-dialog__select-all"
            :model-value="selectedStepIds.length === steps.length"
            @change="(checked: boolean) => toggleAll(checked)"
          >
            全选
          </el-checkbox>
        </div>

        <div v-if="canApprove" class="plan-dialog__section">
          <div class="plan-dialog__label">拒绝原因（拒绝时必填）</div>
          <el-input
            v-model="rejectReason"
            type="textarea"
            :rows="2"
            placeholder="请说明拒绝该计划的原因"
          />
        </div>

        <div v-if="approvalToken" class="plan-dialog__section">
          <div class="plan-dialog__label">
            审批 Token
            <el-button link type="primary" @click="copyToken">
              复制 Token
            </el-button>
          </div>
          <div class="text-mono plan-dialog__token">{{ approvalToken }}</div>
          <div class="plan-dialog__hint">
            复制此 Token 并粘贴到你的 AI agent 中，agent
            会使用它来真正执行已批准的变更。
          </div>
        </div>
      </template>
    </div>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
      <el-button
        v-if="canApprove"
        :loading="submitting"
        type="success"
        @click="onApprove"
      >
        {{ selectedStepIds.length > 0 ? '批准选中' : '全部批准' }}
      </el-button>
      <el-button
        v-if="canApprove"
        :loading="submitting"
        type="warning"
        @click="onReject"
      >
        拒绝
      </el-button>
      <el-button
        v-if="canRollback"
        :loading="submitting"
        type="warning"
        plain
        @click="onRollback"
      >
        回滚
      </el-button>
      <el-button :loading="submitting" type="danger" plain @click="onDelete">
        删除
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.plan-dialog__section {
  margin-top: 14px;
}

.plan-dialog__label {
  margin-bottom: 6px;
  font-weight: 600;
}

.plan-dialog__meta {
  margin-left: 8px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.plan-dialog__select-all {
  margin-top: 6px;
}

.plan-dialog__token {
  padding: 6px 8px;
  overflow-wrap: anywhere;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.plan-dialog__hint {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.mb10 {
  margin-bottom: 10px;
}

.text-mono {
  font-family: SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace;
}
</style>
