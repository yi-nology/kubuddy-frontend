<script setup lang="ts">
/**
 * Agent 变更审批（MCP change plans）。
 *
 * 对齐上游 Kuboard v4.3.7.1：
 *  - 上游的 TaskSummaryBar / TaskApproveDialog / ReviewQueue 三块能力，
 *    复刻端落成「顶部任务分组条 + 行内操作 + 审批弹窗」；
 *  - 这组接口**无 KuBuddy 响应信封**（上游直接返回 Map/List）：
 *    listPlans ⇒ { list, pageNum, pageSize, total }；
 *    taskSummary ⇒ **裸数组**；approve/reject ⇒ { success, ... }。
 *    ⇒ 统一响应拦截器按「body 有没有 code 字段」区分信封与裸体，
 *      这里拿到的就是后端原样返回的结构，不要再解 .data。
 */
import type { ChangePlanTaskSummary } from '#/api/core/change-plan';

import { computed, onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import {
  approveChangePlan,
  deleteChangePlan,
  getChangePlanTaskSummary,
  listChangePlans,
  rejectChangePlan,
  rollbackChangePlan,
} from '#/api/core/change-plan';

import TaskApproveDialog from './components/TaskApproveDialog.vue';
import TaskSummaryBar from './components/TaskSummaryBar.vue';

defineOptions({ name: 'AgentChangePlans' });

const loading = ref(false);
/** 任务分组摘要（裸数组）。 */
const taskGroups = ref<ChangePlanTaskSummary[]>([]);
/** 当前选中的任务 id（null = 全部）。 */
const activeTaskId = ref<null | string>(null);
/** 状态筛选（后端 listPlans 支持 status 参数）。 */
const statusFilter = ref('');
/** 关键字（前端过滤）。 */
const keyword = ref('');
/** 审批弹窗。 */
const approveVisible = ref(false);
const approvePlanId = ref('');

const STATUS_OPTIONS = [
  { label: '全部状态', value: '' },
  { label: '草稿中', value: 'CREATED' },
  { label: '待审批', value: 'PENDING' },
  { label: '已批准', value: 'APPROVED' },
  { label: '执行中', value: 'APPLYING' },
  { label: '部分已执行', value: 'PARTIAL_APPLIED' },
  { label: '已执行', value: 'APPLIED' },
  { label: '已失败', value: 'FAILED' },
  { label: '已拒绝', value: 'REJECTED' },
  { label: '已取消', value: 'CANCELED' },
  { label: '已过期', value: 'EXPIRED' },
];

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

/** 后端 plan 视图 ⇒ 表格行（字段名对齐上游 toPlanListView）。 */
function toRow(p: any) {
  return {
    __raw: p,
    approvedAt: p?.approvedAt ?? '',
    clientName: p?.clientName ?? '',
    createdAt: p?.createdAt ?? '',
    dangerLevel: p?.dangerLevel ?? '',
    description: p?.description ?? '',
    expiresAt: p?.expiresAt ?? '',
    planId: p?.planId ?? '',
    state: p?.status ?? '',
    stepCount: Array.isArray(p?.steps) ? p.steps.length : 0,
  };
}

/** 状态徽章颜色。 */
function statusType(s?: string): string {
  if (s === 'PENDING' || s === 'CREATED') return 'warning';
  if (s === 'APPROVED' || s === 'APPLYING') return 'info';
  if (s === 'APPLIED' || s === 'PARTIAL_APPLIED') return 'success';
  if (s === 'FAILED') return 'danger';
  return 'info';
}

/** 全部行（缓存起来，任务分组筛选与批量批准都要用）。 */
const allRows = ref<Record<string, any>[]>([]);

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'planId', title: 'Plan ID', width: 200 },
      { field: 'clientName', title: 'Agent', width: 140 },
      { field: 'description', title: '操作目的', width: 260 },
      {
        field: 'state',
        slots: { default: 'state' },
        title: '状态',
        width: 120,
      },
      {
        field: 'dangerLevel',
        slots: { default: 'dangerLevel' },
        title: '危险度',
        width: 110,
      },
      { field: 'stepCount', title: '步骤数', width: 100 },
      { field: 'createdAt', title: '创建时间', width: 200 },
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 220,
      },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

/** 当前筛选后的行。 */
const visibleRows = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  let rows = allRows.value;
  if (activeTaskId.value) {
    // 任务分组筛选：task-summary 的分组里带 planIds 清单。
    const group = taskGroups.value.find(
      (g) => (g.taskId ?? null) === activeTaskId.value,
    );
    const ids = new Set(group?.planIds);
    rows = rows.filter((r) => ids.has(r.planId));
  }
  if (kw) {
    rows = rows.filter(
      (r) =>
        String(r.planId ?? '')
          .toLowerCase()
          .includes(kw) ||
        String(r.description ?? '')
          .toLowerCase()
          .includes(kw) ||
        String(r.clientName ?? '')
          .toLowerCase()
          .includes(kw),
    );
  }
  return rows;
});

/** 灌表格。 */
function applyRows() {
  gridApi.setGridOptions({ data: visibleRows.value });
}

/** 拉列表。 */
async function load() {
  loading.value = true;
  try {
    const res: any = await listChangePlans({
      pageNum: 1,
      pageSize: 200,
      status: statusFilter.value || undefined,
    });
    allRows.value = (res?.list ?? []).map((item: any) => toRow(item));
    applyRows();
  } catch {
    allRows.value = [];
    applyRows();
  } finally {
    loading.value = false;
  }
}

/** 拉任务分组摘要（裸数组）。 */
async function loadTaskGroups() {
  try {
    const res: any = await getChangePlanTaskSummary();
    taskGroups.value = Array.isArray(res) ? res : [];
  } catch {
    taskGroups.value = [];
  }
}

/** 刷新全部。 */
async function refreshAll() {
  await Promise.allSettled([load(), loadTaskGroups()]);
}

/** 打开审批弹窗。 */
function openApprove(row: any) {
  approvePlanId.value = row.planId;
  approveVisible.value = true;
}

/** 行内拒绝（带原因）。 */
async function onReject(row: any) {
  let reason: string;
  try {
    const result = await ElMessageBox.prompt(
      `请说明拒绝计划 ${row.planId} 的原因`,
      '拒绝变更计划',
      {
        confirmButtonText: '确认',
        cancelButtonText: '取消',
        inputPlaceholder: '请说明拒绝该计划的原因',
        inputValidator: (value: string) =>
          value && value.trim() ? true : '拒绝原因不能为空',
      },
    );
    reason = result?.value ?? '';
  } catch {
    return;
  }
  try {
    const res: any = await rejectChangePlan(row.planId, reason);
    if (res?.success === false) {
      ElMessage.error(res?.message || '拒绝失败');
      return;
    }
    ElMessage.success('已拒绝');
    await refreshAll();
  } catch (error: any) {
    ElMessage.error(`拒绝失败：${error?.message ?? String(error)}`);
  }
}

/** 行内删除（二次确认）。 */
async function onDelete(row: any) {
  try {
    await ElMessageBox.confirm(
      `确定删除变更计划 ${row.planId}？删除后不可恢复。`,
      '删除变更计划',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    const res: any = await deleteChangePlan(row.planId);
    if (res?.success === false) {
      ElMessage.error(res?.message || '删除失败');
      return;
    }
    ElMessage.success('已删除');
    await refreshAll();
  } catch (error: any) {
    ElMessage.error(`删除失败：${error?.message ?? String(error)}`);
  }
}

/** 行内回滚（二次确认）。 */
async function onRollback(row: any) {
  try {
    await ElMessageBox.confirm(
      `确定将计划 ${row.planId} 中已应用的步骤回滚到应用前快照？仅携带 before 快照的步骤会被恢复。`,
      '回滚已应用的变更',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    const res: any = await rollbackChangePlan(row.planId);
    if (res?.success === false) {
      ElMessage.error(res?.message || '回滚失败');
      return;
    }
    ElMessage.success('已回滚');
    await refreshAll();
  } catch (error: any) {
    ElMessage.error(`回滚失败：${error?.message ?? String(error)}`);
  }
}

/**
 * 批量批准任务内的未决计划（对齐上游 TaskSummaryBar 的「批量批准」）。
 *
 * 上游语义：只支持**全部批准**（每个计划的全部步骤），每个计划独立提交，
 * 某个失败不会回滚其它已批准的计划 ⇒ 这里逐个提交并汇总成败。
 *
 * ⚠️ 计划来源用 task-summary 分组里的 planIds（后端 listPlans 目前不按
 *    task_id 过滤，不能靠列表接口按任务查）。
 */
async function onBatchApprove(group: ChangePlanTaskSummary) {
  const ids = group.planIds ?? [];
  const targets = allRows.value.filter(
    (r) => ids.includes(r.planId) && r.state === 'PENDING',
  );
  if (targets.length === 0) {
    ElMessage.warning('该任务下没有待批准的变更计划');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将批准 ${targets.length} 个计划的全部步骤，批准后 Agent 可立即执行。是否继续？`,
      '再次确认批量批准',
      { type: 'warning' },
    );
  } catch {
    return;
  }

  let ok = 0;
  let failed = 0;
  for (const target of targets) {
    try {
      const res: any = await approveChangePlan(target.planId);
      if (res?.success === false) failed += 1;
      else ok += 1;
    } catch {
      failed += 1;
    }
  }
  if (failed > 0) {
    ElMessage.warning(`批量批准完成：成功 ${ok} 个，失败 ${failed} 个`);
  } else {
    ElMessage.success(`批量批准完成：成功 ${ok} 个`);
  }
  await refreshAll();
}

/** 重置筛选。 */
function onReset() {
  keyword.value = '';
  statusFilter.value = '';
  activeTaskId.value = null;
  applyRows();
}

onMounted(refreshAll);
</script>

<template>
  <div v-loading="loading" class="page">
    <TaskSummaryBar
      :active-key="activeTaskId"
      :groups="taskGroups"
      @approve="onBatchApprove"
      @select="activeTaskId = $event"
    />

    <div class="toolbar">
      <el-input
        v-model="keyword"
        class="w-64"
        clearable
        placeholder="搜索 Plan ID / 操作目的 / Agent"
        @keyup.enter="applyRows"
      />
      <el-select
        v-model="statusFilter"
        class="w-40"
        placeholder="状态"
        @change="load"
      >
        <el-option
          v-for="opt in STATUS_OPTIONS"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-button type="primary" @click="refreshAll">刷新</el-button>
      <el-button @click="onReset">重置</el-button>
      <span v-if="activeTaskId" class="task-filter">
        当前任务：{{ activeTaskId }}
        <el-button link type="primary" @click="activeTaskId = null">
          显示全部任务
        </el-button>
      </span>
    </div>

    <Grid>
      <template #state="{ row }">
        <el-tag :type="statusType(row.state)" effect="light">
          {{ STATUS_TEXT[row.state] || row.state || '-' }}
        </el-tag>
      </template>
      <template #dangerLevel="{ row }">
        <el-tag
          :type="row.dangerLevel === 'HIGH' ? 'danger' : 'info'"
          effect="light"
        >
          {{ DANGER_TEXT[row.dangerLevel] || row.dangerLevel || '-' }}
        </el-tag>
      </template>
      <template #action="{ row }">
        <a class="row-action" @click.stop="openApprove(row)">审批</a>
        <a
          v-if="row.state === 'PENDING'"
          class="row-action"
          @click.stop="onReject(row)"
          >拒绝</a
        >
        <a
          v-if="row.state === 'APPLIED' || row.state === 'PARTIAL_APPLIED'"
          class="row-action"
          @click.stop="onRollback(row)"
          >回滚</a
        >
        <a class="row-action" @click.stop="onDelete(row)">删除</a>
      </template>
    </Grid>

    <TaskApproveDialog
      v-model="approveVisible"
      :plan-id="approvePlanId"
      @changed="refreshAll"
    />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.w-64 {
  width: 260px;
}

.w-40 {
  width: 160px;
}

.task-filter {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}
</style>
