import { requestClient } from '#/api/request';

/**
 * 审计（audit-event / audit-session-summary / revision-history）。
 *
 * ⚠️ 后端返回的是 **KuBuddy CRD 形态**（metadata / spec / status），不是扁平字段：
 *      spec.requestId / spec.userId / spec.reqTime / spec.verb / spec.duration …
 *      status.status / status.userAgent / status.request / status.response
 *   request / response 是**解压后的原始报文字符串**（不是对象）。
 *
 * 契约（已实测，勿按上游 Java 改）：
 *   - GET /api/audit.kubuddy.cn/v4/audit-event/{uid}?requestTime=<ISO>
 *       ⇒ KuboardResponse<AuditEvent>；requestTime 直接用列表行的 spec.reqTime
 *   - GET /api/audit.kubuddy.cn/v4/audit-event/session-summary
 *       ⇒ KuboardResponse<{ list, pageNum, pageSize, total }>（按会话聚合，clientKind 上游强制 mcp）
 *   - GET /api/audit.kubuddy.cn/v4/revision-history
 *       ⇒ 与 audit-event 同形 + tableExists；**apiGroup 必须显式传**（缺参会 500）
 */

/** 审计事件 metadata（CRD）。 */
export interface AuditEventMetadata {
  createTime?: string;
  name?: string;
  uid?: string;
  [key: string]: unknown;
}

/** 审计事件 spec（CRD 形态，字段与上游 AuditEvent.spec 一一对应）。 */
export interface AuditEventSpec {
  /** 访问密钥（MCP / CLI 场景）。 */
  accessKeyId?: string;
  apiGroup?: string;
  clientKind?: string;
  clientName?: string;
  clientVersion?: string;
  clusterId?: string;
  /** 耗时（毫秒）。 */
  duration?: number;
  instance?: string;
  /** HTTP Method（GET / POST / PUT / DELETE …）。 */
  method?: string;
  namespace?: string;
  planId?: string;
  planStepId?: string;
  remoteIp?: string;
  reqTime?: string;
  requestId?: string;
  resource?: string;
  scopeType?: string;
  sessionId?: string;
  /** 会话 ID 来源：header（客户端透传）/ fallback（服务端兜底生成）。 */
  sessionIdOrigin?: string;
  uid?: string;
  userId?: string;
  userSource?: string;
  userName?: string;
  /** 动作枚举：get / list / create / update / delete … */
  verb?: string;
}

/** 审计事件 status（CRD）。 */
export interface AuditEventStatus {
  appName?: string;
  hostName?: string;
  /** 请求报文（解压后的 JSON 字符串）。 */
  request?: string;
  /** 响应报文（解压后的 JSON 字符串）。 */
  response?: string;
  /** HTTP 状态码。 */
  status?: number;
  url?: string;
  userAgent?: string;
}

/** 审计事件（CRD 形态）。 */
export interface AuditEvent {
  apiVersion?: string;
  kind?: string;
  metadata: AuditEventMetadata;
  spec: AuditEventSpec;
  status: AuditEventStatus;
  /** 兼容早期扁平字段（旧列表代码按扁平字段取值，保留可选以免破坏调用方）。 */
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

/** 通用分页响应（pageNum ≥ 1，pageSize 1–100）。 */
export interface Page<T> {
  list: T[];
  pageNum: number;
  pageSize: number;
  total: number;
}

/** 会话聚合行（GET /audit-event/session-summary）。 */
export interface AuditSessionSummary {
  accessKeyId?: string;
  /** 会话结束时间（ISO）。 */
  endTime?: string;
  failCount?: number;
  clusterCount?: number;
  clientName?: string;
  clientVersion?: string;
  opCount?: number;
  planCount?: number;
  sessionId?: string;
  sessionIdOrigin?: string;
  /** 会话开始时间（ISO）。 */
  startTime?: string;
  successCount?: number;
  userId?: string;
  userName?: string;
}

/**
 * 审计查询参数（事件列表与会话聚合共用；参数名逐字对齐后端）。
 *
 * 时间参数为 ISO-8601 字符串；pageNum ≥ 1；pageSize 1–100。
 */
export interface AuditEventQuery {
  accessKeyId?: string;
  /** 资源分组；核心组传空串（后端 API 组为空 ⇒ api）。 */
  apiGroup?: string;
  /** 客户端类型：browser / mcp / helm / cli / internal。 */
  clientKind?: string;
  clientName?: string;
  endTime?: string;
  name?: string;
  pageNum?: number;
  pageSize?: number;
  planId?: string;
  resource?: string;
  scopeCluster?: string;
  scopeNamespace?: string;
  scopeType?: string;
  sessionId?: string;
  startTime?: string;
  status?: number;
  userId?: string;
  verb?: string;
  verbs?: string[];
}

/** 修订历史查询参数（revision-history）。apiGroup 必传（缺参会 500）。 */
export interface RevisionHistoryQuery {
  apiGroup: string;
  endTime: string;
  name: string;
  pageNum: number;
  pageSize: number;
  resource: string;
  scopeCluster: string;
  scopeNamespace?: string;
  scopeType: string;
  startTime: string;
  /** 修订类动作固定 create / update / delete。 */
  verbs: string[];
}

/** 修订历史响应（在通用分页上多一个 tableExists）。 */
export interface RevisionHistoryPage extends Page<AuditEvent> {
  /** 该月是否已建审计分表；false ⇒ 该月没有审计记录。 */
  tableExists?: boolean;
}

/** 列出审计事件。 */
export function listAuditEvents(params: AuditEventQuery) {
  return requestClient.get<Page<AuditEvent>>(
    '/api/audit.kubuddy.cn/v4/audit-event',
    { params },
  );
}

/** 审计事件详情（uid = metadata.uid，requestTime = spec.reqTime）。 */
export function getAuditEvent(params: { requestTime: string; uid: string }) {
  return requestClient.get<AuditEvent>(
    `/api/audit.kubuddy.cn/v4/audit-event/${encodeURIComponent(params.uid)}`,
    { params: { requestTime: params.requestTime } },
  );
}

/** 按会话聚合列出 MCP 操作（clientKind 由调用方固定传 mcp）。 */
export function listAuditSessionSummary(params: AuditEventQuery) {
  return requestClient.get<Page<AuditSessionSummary>>(
    '/api/audit.kubuddy.cn/v4/audit-event/session-summary',
    { params },
  );
}

/**
 * 资源修订历史（按月份分表）。
 *
 * ⚠️ apiGroup 必须显式传（核心组传空串），缺参后端 500。
 */
export function listRevisionHistory(params: RevisionHistoryQuery) {
  return requestClient.get<RevisionHistoryPage>(
    '/api/audit.kubuddy.cn/v4/revision-history',
    { params },
  );
}
