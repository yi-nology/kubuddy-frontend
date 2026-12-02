import { requestClient } from '#/api/request';

/**
 * 登录待办相关（对齐上游 Kuboard v4.3.7.1 login 模块）。
 *
 * 上游把「同步失败」「受限同步」做成**登录待办**：用户登录后在首页/待办栏
 * 看到一条聚合提示，并可以按人静音若干天。
 */

/** 同步失败待办状态（对应 KuboardSyncFailedTodoStatus）。 */
export interface SyncFailedTodoStatus {
  /** 平台是否启用「同步失败」待办。 */
  enabled?: boolean;
  /** 当前用户可见的同步失败资源数。 */
  failingResourceCount?: number;
  /** 当前是否处于静音期内。 */
  muted?: boolean;
  /** 静音截止时间（未静音时为空）。 */
  mutedUntil?: string;
  /** 此刻是否会产出待办（enabled && !muted && count > 0）。 */
  todoVisible?: boolean;
}

/** 查询同步失败待办状态。 */
export function getSyncFailedTodoStatus() {
  return requestClient.get<SyncFailedTodoStatus>(
    '/api/login.kuboard.cn/v4/login-sync-failed/status',
  );
}

/** 静音「同步失败」待办（返回静音截止时间）。 */
export function muteSyncFailedTodo() {
  return requestClient.post<string>(
    '/api/login.kuboard.cn/v4/login-sync-failed/mute',
  );
}

/** 静音「受限同步」待办（返回静音截止时间）。 */
export function muteSyncDegradedTodo() {
  return requestClient.post<string>(
    '/api/login.kuboard.cn/v4/login-sync-degraded/mute',
  );
}
