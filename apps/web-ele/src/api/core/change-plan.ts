import { requestClient } from '#/api/request';

/**
 * Agent 变更审批（对应上游 cn.kuboard.mcp.plan.ChangePlanController）。
 *
 * ⚠️ 这组接口**不走 KuBuddy 响应信封**：上游直接返回 Map/List
 *    （listPlans ⇒ { list, pageNum, pageSize, total }；taskSummary ⇒ **裸数组**）。
 *    统一响应拦截器按「body 里有没有 code 字段」区分信封与裸体
 *    ⇒ 这组接口拿到的就是后端原样返回的结构，页面上不要再解 .data。
 */

/** 变更计划步骤（对应上游 toStepModel）。 */
export interface ChangePlanStep {
  /** 该步是否已批准。 */
  approved?: boolean;
  /** apply 返回码。 */
  applyStatusCode?: number;
  /** apply 响应体。 */
  applyRespBody?: string;
  /** 步骤参数。 */
  args?: Record<string, any>;
  /** 执行前的对象快照（回滚依据）。 */
  beforeObj?: string;
  /** 执行后的对象快照。 */
  afterObj?: string;
  /** 所属集群。 */
  clusterId?: string;
  /** 危险度（LOW / MEDIUM / HIGH）。 */
  dangerLevel?: string;
  /** 步骤说明。 */
  description?: string;
  /** dryRun 返回码。 */
  dryRunStatusCode?: number;
  /** dryRun 响应体。 */
  dryRunRespBody?: string;
  /** 该步是否不支持 dryRun。 */
  dryRunUnsupported?: boolean;
  /** 失败原因。 */
  errorMessage?: string;
  /** 命名空间。 */
  namespace?: string;
  /** 目标资源。 */
  resource?: string;
  /** 步骤 id（部分批准时按它下发）。 */
  stepId?: string;
  /** 步骤状态。 */
  status?: string;
  /** 调用的工具名。 */
  toolName?: string;
}

/** 变更计划（对应上游 toPlanListView / toPlanDetailView）。 */
export interface ChangePlan {
  /** 一次性审批 Token（仅详情视图有）。 */
  approvalToken?: string;
  /** 批准时间。 */
  approvedAt?: string;
  /** 发起方（agent 客户端名）。 */
  clientName?: string;
  /** 创建时间。 */
  createdAt?: string;
  /** 危险度。 */
  dangerLevel?: string;
  /** 操作目的。 */
  description?: string;
  /** 过期时间。 */
  expiresAt?: string;
  /** Plan ID。 */
  planId?: string;
  /** 计划状态。 */
  status?: string;
  /** 步骤列表。 */
  steps?: ChangePlanStep[];
  /** 所属用户。 */
  userId?: string;
}

/** 列表分页体（上游 listPlans 原样返回，无信封）。 */
export interface ChangePlanPage {
  list?: ChangePlan[];
  pageNum?: number;
  pageSize?: number;
  total?: number;
}

/**
 * 任务分组摘要（上游 taskSummary：**裸数组**，按 clientTaskId 聚合）。
 *
 * 上游排序口径：有待批的排前面 → 未分组的排前面 → 最早过期时间升序。
 */
export interface ChangePlanTaskSummary {
  /** 未决（非终态）计划数。 */
  activeCount?: number;
  /** 已批准数。 */
  approvedCount?: number;
  /** 发起方。 */
  clientName?: string;
  /** 冲突计划数。 */
  conflictCount?: number;
  /** 最早过期时间。 */
  oldestExpiresAt?: null | string;
  /** 待批数。 */
  pendingCount?: number;
  /** 该任务下的 planId 列表。 */
  planIds?: string[];
  /** 任务 id（null = 未分组）。 */
  taskId?: null | string;
  /** 任务标题。 */
  taskTitle?: string;
}

/** 列出变更计划。 */
export function listChangePlans(params: {
  clusterId?: string;
  dangerLevel?: string;
  keyword?: string;
  namespace?: string;
  pageNum?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: string;
  status?: string;
  taskId?: string;
}) {
  return requestClient.get<ChangePlanPage>(
    '/api/mcp.kuboard.cn/v4/change-plans',
    {
      params,
    },
  );
}

/** 任务分组摘要（裸数组）。 */
export function getChangePlanTaskSummary(params?: { status?: string }) {
  return requestClient.get<ChangePlanTaskSummary[]>(
    '/api/mcp.kuboard.cn/v4/change-plans/task-summary',
    { params },
  );
}

/** 变更计划详情（含 approvalToken）。 */
export function getChangePlan(planId: string) {
  return requestClient.get<{ plan?: ChangePlan; success?: boolean }>(
    `/api/mcp.kuboard.cn/v4/change-plans/${encodeURIComponent(planId)}`,
  );
}

/**
 * 批准变更计划。
 *
 * stepIds 为空 ⇒ 全部批准；非空 ⇒ 部分批准（未选中的步骤会被标记为 SKIPPED）。
 */
export function approveChangePlan(planId: string, stepIds?: string[]) {
  return requestClient.post<any>(
    `/api/mcp.kuboard.cn/v4/change-plans/${encodeURIComponent(planId)}/approve`,
    { stepIds: stepIds ?? [] },
  );
}

/** 拒绝变更计划。 */
export function rejectChangePlan(planId: string, reason?: string) {
  return requestClient.post<any>(
    `/api/mcp.kuboard.cn/v4/change-plans/${encodeURIComponent(planId)}/reject`,
    { reason: reason ?? '' },
  );
}

/** 删除变更计划。 */
export function deleteChangePlan(planId: string) {
  return requestClient.delete<any>(
    `/api/mcp.kuboard.cn/v4/change-plans/${encodeURIComponent(planId)}`,
  );
}

/** 回滚已应用的变更（仅 PARTIAL_APPLIED / APPLIED 可回滚）。 */
export function rollbackChangePlan(planId: string) {
  return requestClient.post<any>(
    `/api/mcp.kuboard.cn/v4/change-plans/${encodeURIComponent(planId)}/rollback`,
  );
}
