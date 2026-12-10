/**
 * 接口错误类型与判定（KuBuddy 信封语义的唯一真相源）。
 *
 * 从 `request.ts` 拆出来的原因：该文件此前同时承载「信封拆解 + 错误归一 +
 * 令牌续期 + 客户端装配」四件事，291 行无从测试。错误类型是最底层的公共契约，
 * 单独成文后，`auth-refresh.ts` / 中间件 / 单测都能直接依赖，而不必绕进装配文件。
 */

/**
 * KuBuddy 统一响应信封（与后端 pkg/response.Response 一一对应）。
 *
 * 成功：{ code: 200, data: ... }
 * 业务失败：{ code: 401|4xx|5xx, message: '...' }（HTTP 仍是 200）
 */
export interface KubuddyResponse<T = unknown> {
  code: number;
  data?: T;
  exception?: string;
  message?: string;
  timestamp: string;
}

/** 响应码常量（与前端原实现 Rc 保持一致）。 */
export const Rc = {
  ERROR: 500,
  OVERDUE: 401,
  SUCCESS: 200,
} as const;

/** 业务错误：由响应信封的 code 判定。 */
export class KubuddyApiError extends Error {
  /** 信封里的 code（401 表示令牌过期）。 */
  readonly code: number;
  /** 信封里的 data 段（如 login 400 的 { mfaRequired: true }），供调用方分支判定。 */
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
    this.name = 'KubuddyApiError';
  }
}

/**
 * HTTP 层失败的归一化错误。
 *
 * ⚠️ **为什么必须归一**：`@kubuddy/request` 的 RequestClient 在 axios reject 时
 * 会把**响应体原样抛出**（packages/effects/request/src/request-client/request-client.ts
 * `throw error.response ? error.response.data : error`）
 * ⇒ 调用方拿到的**不是** axios error，而是 `{code, message, timestamp}` 这样的裸响应体
 * ⇒ `error.response.status` / `error.response.data.message` **恒为 undefined**。
 * （上游用的是裸 axios ⇒ 那个形状在上游是能用的；复刻端换了客户端 ⇒ 必须跟着改。）
 *
 * 归一后的字段：
 *   - `message` —— 响应体的 message（**与归一前完全一致** ⇒ 业务提示文案不变），
 *     没有 message 时依次回退 detail / title / `HTTP <status>`；
 *   - `status`  —— HTTP 状态码；
 *   - `code`    —— 响应体里的业务码（没有则等于 HTTP 状态码）；
 *   - `data`    —— 响应体原样（Blob / ProblemDetail 等都在这里）。
 *
 * ⚠️ 归一对象**不能带 `response` 字段**：带的话 RequestClient 的 catch 会再把它
 * 拆回 `response.data`（裸响应体）⇒ 归一等于白做。
 */
export class KubuddyHttpError extends Error {
  /** 业务码（响应体里的 code；没有则等于 HTTP 状态码）。 */
  readonly code: number;
  /** 响应体原样。 */
  readonly data?: unknown;
  /** HTTP 状态码。 */
  readonly status: number;

  constructor(status: number, body: unknown) {
    const record = (body ?? {}) as Record<string, unknown>;
    const message =
      (typeof record.message === 'string' && record.message) ||
      (typeof record.detail === 'string' && record.detail) ||
      (typeof record.title === 'string' && record.title) ||
      `HTTP ${status}`;
    super(message);
    this.name = 'KubuddyHttpError';
    this.status = status;
    this.code = typeof record.code === 'number' ? record.code : status;
    this.data = body;
  }
}

/** 把 HTTP 失败体归一成 KubuddyHttpError。 */
export function normalizeHttpError(
  status: number,
  body: unknown,
): KubuddyHttpError {
  return new KubuddyHttpError(status, body);
}

/**
 * 判断一个错误是否代表「令牌失效」。
 *
 * 三种形态都要覆盖 —— 这正是本仓最容易漏判的地方：
 *   1. `KubuddyHttpError`: status === 401（HTTP 401 归一后）；
 *   2. `KubuddyApiError`:  code === 401（HTTP 200 + 信封 code 401）；
 *   3. **裸响应体** `{ code: 401 }`：RequestClient 在 `request()` 的 catch 里
 *      `throw error.response.data` ⇒ 不走任何响应拦截器的调用方（例如续期用的
 *      独立客户端）拿到的是裸体，`response.status` 恒为 undefined。
 *      **历史上的真缺陷**：透明续期失败分支只判 `error.response.status === 401`，
 *      于是续期 401 永远不回登录页 —— 用户停在一个所有接口 401 的页面上。
 */
export function isUnauthorizedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as Record<string, any>;
  if (record.status === 401) return true;
  if (record.code === 401) return true;
  if (record.response?.status === 401) return true;
  return false;
}

/**
 * 是否**原生 Kubernetes Status 体**（apiserver 的错误响应）。
 *
 * 形态（43 实测，坏集群凭据）：
 *   { "kind": "Status", "status": "Failure", "message": "Unauthorized", "code": 401 }
 *
 * ⚠️ 为什么必须与 KuBuddy 信封分开：apiserver 的 Status 里**也有** `code: 401`，
 *   若不识别，它会被当成 KuBuddy 的信封 code 401（会话失效）⇒ 见 `isClusterProxyAuthFailure`。
 */
export function isKubernetesStatusBody(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const record = body as Record<string, unknown>;
  return record.kind === 'Status' || record.status === 'Failure';
}

/**
 * 是否「**集群侧**鉴权失败」——而不是「**KuBuddy 会话**失效」。
 *
 * ⚠️ 这是 2026-12-09 用户报「有的页面会把我直接踢出去」的根因：
 *   k8s 列表页会对**每个集群**探一次 `/k8s-api/<clusterId>/api/v1/namespaces`
 *   （范围树的名称空间预载）。只要有一个集群的**导入凭据坏了**，apiserver 就回
 *   原生 Status 401；旧实现在拦截器里见 401 就 `notifyUnauthorized`
 *   ⇒ 清令牌、回登录页 ⇒ **一个坏集群把整个控制台的会话打掉**。
 *
 * 两种 401 的判别（43 实测）：集群侧是原生 Status、带 `Kb-Cluster-Name` 头；
 * 会话侧是 KuBuddy 信封（`{code,message,timestamp}`）+ `WWW-Authenticate: Bearer error="invalid_token"`。
 * 这里用「/k8s-api 代理 + 原生 Status 体」两个条件同时成立来判定，
 * 使 KuBuddy 自己在 /k8s-api 上回的会话 401（信封）仍然按会话失效处理。
 */
export function isClusterProxyAuthFailure(
  url: unknown,
  body: unknown,
): boolean {
  const path = typeof url === 'string' ? url : '';
  if (!path.includes('/k8s-api/')) return false;
  return isKubernetesStatusBody(body);
}

/** 判断是否为「业务错误」（有信封 code 的语义失败，区别于网络/HTTP 失败）。 */
export function isKubuddyApiError(error: unknown): error is KubuddyApiError {
  return error instanceof KubuddyApiError;
}
