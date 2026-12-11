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

import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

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
import { listClusters, unwrapList } from '#/api/core/cluster';
import { k8sNamespaces } from '#/api/core/k8s';

import TaskApproveDialog from './components/TaskApproveDialog.vue';
import TaskSummaryBar from './components/TaskSummaryBar.vue';

defineOptions({ name: 'AgentChangePlans' });

const loading = ref(false);
/** 视图：工作台（原版默认）/ 全部记录。 */
const view = ref<'all' | 'desk'>('desk');
const router = useRouter();

/** 工作台的段选（原版四个计数按钮）：pending / running / attention / 全部。 */
const seg = ref<'' | 'attention' | 'pending' | 'running'>('');
/** 集群筛选（后端 listPlans 的 clusterId）。 */
const clusterId = ref('');
/** 命名空间筛选（后端 listPlans 的 namespace）。 */
const namespace = ref('');
/** 集群下拉项。 */
const clusters = ref<{ label: string; value: string }[]>([]);
/** 当前集群的命名空间清单。 */
const namespaces = ref<string[]>([]);
const nsLoading = ref(false);

/** 拉集群下拉（与原版 filters__select 同源）。 */
async function loadClusters() {
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 200 });
    clusters.value = unwrapList(res)
      .map((c: any) => ({
        label: c?.metadata?.name || c?.metadata?.uid || '',
        value: c?.metadata?.uid || '',
      }))
      .filter((x: any) => x.value);
  } catch {
    clusters.value = [];
  }
}

/** 拉命名空间（切集群后才取，走 /k8s-api 代理）。 */
async function loadNamespaces(id: string) {
  namespaces.value = [];
  if (!id) return;
  nsLoading.value = true;
  try {
    const res: any = await k8sNamespaces(id);
    const items = res?.items ?? res?.data?.items ?? [];
    namespaces.value = items.map((i: any) => i?.metadata?.name).filter(Boolean);
  } catch {
    namespaces.value = [];
  } finally {
    nsLoading.value = false;
  }
}

/** 切集群：命名空间要清空重取，列表按新集群刷。 */
async function onClusterChange() {
  namespace.value = '';
  await loadNamespaces(clusterId.value);
  await load();
}

/** 四个计数的口径（原版顶部的 待审批 / 执行中 / 需要关注 / 全部）。 */
const counts = computed(() => {
  const rows = allRows.value;
  const byState = (s: string) => rows.filter((r) => r.state === s).length;
  return {
    all: rows.length,
    applying: byState('APPLYING'),
    attention: byState('FAILED') + byState('EXPIRED'),
    pending: byState('PENDING'),
  };
});
/** 无任何计划 ⇒ 渲染原版的引导空态。 */
const isEmpty = computed(() => counts.value.all === 0);

/** 空态里的 MCP 配置片段（origin 取当前浏览器地址，与原版一致）。 */
const mcpConfigText = computed(() =>
  JSON.stringify(
    {
      mcpServers: {
        kuboard: {
          url: `${window.location.origin}/mcp`,
          headers: { Authorization: 'Bearer <AK>.<SK>' },
        },
      },
    },
    null,
    2,
  ),
);

async function copyMcpConfig() {
  try {
    await navigator.clipboard.writeText(mcpConfigText.value);
    ElMessage.success('已复制 MCP 配置');
  } catch {
    ElMessage.error('复制失败，请手动选中 pre 内容复制');
  }
}

/** 原版这三个按钮的落点：文档站 v4/mcp/、个人信息里的访问密钥页。 */
function openMcpDoc() {
  window.open('https://kuboard.cn/v4/mcp/', '_blank', 'noopener,noreferrer');
}

function gotoKeySecrets() {
  router.push({ path: '/profile', query: { tab: 'keySecrets' } });
}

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
  switch (seg.value) {
    case 'attention': {
      rows = rows.filter((r) => r.state === 'FAILED' || r.state === 'EXPIRED');

      break;
    }
    case 'pending': {
      rows = rows.filter((r) => r.state === 'PENDING');

      break;
    }
    case 'running': {
      rows = rows.filter((r) => r.state === 'APPLYING');

      break;
    }
    // No default
  }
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

// 关键字与段选是前端过滤（后端不认 keyword 之外的组合），
// 直接盯着可见行集合灌表，避免 v-model 与 @input 的时序问题。
watch(visibleRows, applyRows);

/** 拉列表。 */
async function load() {
  loading.value = true;
  try {
    const res: any = await listChangePlans({
      clusterId: clusterId.value || undefined,
      namespace: namespace.value || undefined,
      pageNum: 1,
      // 后端 listPlans 校验 pageSize <= 100，超过直接 400。
      pageSize: 100,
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

/** 批量批准：任务分组条上的「批准」按钮，作用于该分组下所有待批计划。 */
async function onBatchApprove(group: any) {
  const ids: string[] = group?.planIds ?? [];
  const rows = allRows.value.filter(
    (r) => ids.includes(r.planId) && r.state === 'PENDING',
  );
  if (rows.length === 0) {
    ElMessage.warning('该任务下没有待批准的变更计划');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将批准 ${rows.length} 个计划的全部步骤，批准后 Agent 可立即执行。是否继续？`,
      '再次确认批量批准',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  let ok = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const res: any = await approveChangePlan(row.planId);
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
  seg.value = '';
  applyRows();
}

/** 段选回到「全部」。 */
function onResetSeg() {
  seg.value = '';
}

onMounted(async () => {
  void loadClusters();
  await refreshAll();
});
</script>
<template>
  <div v-loading="loading" class="page">
    <div class="page-head">
      <svg class="page-ico" viewBox="0 0 1024 1024" aria-hidden="true">
        <path
          fill="currentColor"
          d="M512 64 617 407l343 105-343 105-105 343-105-343L64 512l343-105z"
        />
      </svg>
      <span class="page-title">Agent 变更审批</span>
    </div>

    <div class="view-bar">
      <div class="view-seg" role="tablist">
        <button
          type="button"
          class="view-btn"
          role="tab"
          :aria-selected="view === 'desk'"
          :class="{ 'is-active': view === 'desk' }"
          @click="view = 'desk'"
        >
          工作台
        </button>
        <button
          type="button"
          class="view-btn"
          role="tab"
          :aria-selected="view === 'all'"
          :class="{ 'is-active': view === 'all' }"
          @click="view = 'all'"
        >
          全部记录
        </button>
      </div>
      <span class="live-chip">
        <span class="live-chip__dot"></span>
        实时同步
      </span>
    </div>

    <div v-if="view === 'desk'" class="workbench">
      <div class="filters">
        <div class="filter-seg">
          <button
            type="button"
            :class="{ 'is-active': seg === 'pending' }"
            @click="seg = seg === 'pending' ? '' : 'pending'"
          >
            待审批
            <span class="filter-seg__count is-warn">{{ counts.pending }}</span>
          </button>
          <button
            type="button"
            :class="{ 'is-active': seg === 'running' }"
            @click="seg = seg === 'running' ? '' : 'running'"
          >
            执行中 <span class="filter-seg__count">{{ counts.applying }}</span>
          </button>
          <button
            type="button"
            :class="{ 'is-active': seg === 'attention' }"
            @click="seg = seg === 'attention' ? '' : 'attention'"
          >
            需要关注
            <span class="filter-seg__count is-danger">{{
              counts.attention
            }}</span>
          </button>
          <button
            type="button"
            :class="{ 'is-active': seg === '' }"
            @click="onResetSeg()"
          >
            全部 <span class="filter-seg__count">{{ counts.all }}</span>
          </button>
        </div>

        <div class="filters__right">
          <el-select
            v-model="clusterId"
            class="filters__select"
            clearable
            filterable
            placeholder="集群"
            @change="onClusterChange"
          >
            <el-option
              v-for="opt in clusters"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <el-select
            v-model="namespace"
            class="filters__select"
            clearable
            filterable
            :loading="nsLoading"
            placeholder="命名空间"
            @change="load"
          >
            <el-option
              v-for="ns in namespaces"
              :key="ns"
              :label="ns"
              :value="ns"
            />
          </el-select>
          <el-input
            v-model="keyword"
            class="filters__search"
            clearable
            placeholder="搜索对象 / Plan ID / 任务"
            @clear="applyRows"
            @input="applyRows"
          >
            <template #prefix>
              <svg
                class="search-ico"
                viewBox="0 0 1024 1024"
                aria-hidden="true"
              >
                <path
                  fill="currentColor"
                  d="m795.9 750.7 125 124.9a32 32 0 0 1-45.2 45.3L750.7 795.9a416 416 0 1 1 45.2-45.2zM480 832a352 352 0 1 0 0-704 352 352 0 0 0 0 704"
                />
              </svg>
            </template>
          </el-input>
        </div>
      </div>

      <div v-if="isEmpty" class="onboarding">
        <div class="onboarding__card">
          <div class="onboarding__icon">
            <svg viewBox="0 0 1024 1024" aria-hidden="true">
              <path
                fill="currentColor"
                d="M512 64 617 407l343 105-343 105-105 343-105-343L64 512l343-105z"
              />
            </svg>
          </div>
          <h2>还没有 agent 提交变更</h2>
          <p class="onboarding__sub">
            接入你的 AI 助手，所有写操作都会先在这里等你确认
          </p>
          <ol class="onboarding__steps">
            <li>
              <span class="onboarding__no mono">01</span>
              <b>获取访问密钥</b>
              <span
                >在「个人信息 → 访问密钥」创建 AK/SK，不要提交到代码仓库。</span
              >
            </li>
            <li>
              <span class="onboarding__no mono">02</span>
              <b>粘贴 MCP 配置</b>
              <span>一键复制 mcpServers 配置到你惯用的 AI 助手。</span>
            </li>
            <li>
              <span class="onboarding__no mono">03</span>
              <b>让 agent 提交计划</b>
              <span>agent 只会创建计划，执行必须经过你的批准。</span>
            </li>
          </ol>
          <pre class="onboarding__code mono">{{ mcpConfigText }}</pre>
          <p class="onboarding__hint">
            复制配置后，让 agent 调用 create_plan / append_step_to_plan /
            finalize_plan 即可。
          </p>
          <div class="onboarding__actions">
            <el-button type="primary" @click="copyMcpConfig">
              复制 MCP 配置
            </el-button>
            <el-button @click="gotoKeySecrets">去创建访问密钥</el-button>
            <el-button link type="primary" @click="openMcpDoc">
              阅读 KuBuddy mcp 使用文档
            </el-button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="view === 'all'" class="records">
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
          @input="applyRows"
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
    </div>

    <TaskApproveDialog
      v-model="approveVisible"
      :plan-id="approvePlanId"
      @changed="refreshAll"
    />
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
}

.page-head {
  display: flex;
  gap: 8px;
  align-items: center;
}

.page-ico {
  width: 18px;
  height: 18px;
  color: var(--el-color-primary);
}

.page-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.view-bar {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.view-seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.view-btn {
  padding: 4px 12px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 4px;
}

.view-btn.is-active {
  font-weight: 600;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  box-shadow: 0 1px 2px rgb(0 0 0 / 8%);
}

.live-chip {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.live-chip__dot {
  width: 6px;
  height: 6px;
  background: var(--el-color-success);
  border-radius: 50%;
}

.workbench {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.filter-seg {
  display: inline-flex;
  gap: 6px;
}

.filter-seg button {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  padding: 4px 10px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 14px;
}

.filter-seg button.is-active {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}

.filter-seg__count {
  font-size: 12px;
}

.filter-seg__count.is-warn {
  color: var(--el-color-warning);
}

.filter-seg__count.is-danger {
  color: var(--el-color-danger);
}

.filters__right {
  display: flex;
  gap: 8px;
  align-items: center;
}

.filters__select {
  width: 180px;
}

.filters__search {
  width: 260px;
}

.search-ico {
  width: 14px;
  height: 14px;
  color: var(--el-text-color-placeholder);
}

.onboarding {
  display: flex;
  justify-content: center;
  padding: 24px 0 32px;
}

.onboarding__card {
  box-sizing: border-box;
  width: 100%;
  max-width: 720px;
  padding: 28px 32px;
  text-align: center;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}

.onboarding__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin: 0 auto 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: 10px;
}

.onboarding__icon svg {
  width: 24px;
  height: 24px;
}

.onboarding__card h2 {
  margin: 0 0 6px;
  font-size: 18px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.onboarding__sub {
  margin: 0 0 20px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.onboarding__steps {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0;
  margin: 0 0 18px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  text-align: left;
  list-style: none;
}

.onboarding__steps li {
  display: flex;
  gap: 10px;
  align-items: center;
}

.onboarding__steps b {
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.onboarding__no {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: 50%;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.onboarding__code {
  padding: 14px 16px;
  margin: 0 0 12px;
  overflow-x: auto;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-primary);
  text-align: left;
  background: var(--el-fill-color-light);
  border-radius: 8px;
}

.onboarding__hint {
  margin: 0 0 18px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.onboarding__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}

.records {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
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
