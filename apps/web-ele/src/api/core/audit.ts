import { requestClient } from '#/api/request';

/** 审计事件（对应原版 audit-event）。 */
export interface AuditEvent {
  accessKeyId?: string;
  client?: string;
  clientIp?: string;
  clientType?: string;
  duration?: string;
  name?: string;
  object?: string;
  operation?: string;
  planId?: string;
  requestId?: string;
  resourceGroup?: string;
  resourceType?: string;
  scopeType?: string;
  sessionId?: string;
  startTime?: string;
  statusCode?: number;
  userId?: string;
  username?: string;
}

export interface Page<T> {
  list: T[];
  pageNum: number;
  pageSize: number;
  total: number;
}

/** 列出审计事件。 */
export function listAuditEvents(params: {
  endTime?: string;
  pageNum?: number;
  pageSize?: number;
  sessionId?: string;
  startTime?: string;
  userId?: string;
}) {
  return requestClient.get<Page<AuditEvent>>(
    '/api/audit.kuboard.cn/v4/audit-event',
    { params },
  );
}
