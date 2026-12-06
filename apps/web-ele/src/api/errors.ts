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

/** 判断是否为「业务错误」（有信封 code 的语义失败，区别于网络/HTTP 失败）。 */
export function isKubuddyApiError(error: unknown): error is KubuddyApiError {
  return error instanceof KubuddyApiError;
}
