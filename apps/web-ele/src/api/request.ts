import type { RequestClientOptions } from '@kubuddy/request';

import { useAppConfig } from '@kubuddy/hooks';
import { preferences } from '@kubuddy/preferences';
import { RequestClient } from '@kubuddy/request';
import { useAccessStore } from '@kubuddy/stores';

const { apiURL } = useAppConfig(import.meta.env, import.meta.env.PROD);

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
 * 会把**响应体原样抛出**（packages/effects/request/src/request-client/request-client.ts:158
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

/** 令牌失效回调（由 store/auth 注册：清令牌 + 回登录页）。 */
let unauthorizedHandler: (() => Promise<void> | void) | null = null;

export function setUnauthorizedHandler(
  fn: (() => Promise<void> | void) | null,
) {
  unauthorizedHandler = fn;
}

function createRequestClient(baseURL: string, options?: RequestClientOptions) {
  const client = new RequestClient({
    ...options,
    baseURL,
  });

  // 请求头：Bearer 令牌 + 语言
  client.addRequestInterceptor({
    fulfilled: async (config) => {
      const accessStore = useAccessStore();
      const token = accessStore.accessToken;
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      config.headers['Accept-Language'] = preferences.app.locale;
      return config;
    },
  });

  // 响应信封拆解 + 401 处理
  client.addResponseInterceptor({
    fulfilled: async (response) => {
      const { config, data: body, status } = response;
      if (config.responseReturn === 'raw') {
        return response;
      }
      if (status >= 200 && status < 300) {
        const envelope = body as KubuddyResponse;
        const code = envelope?.code;
        if (code === undefined || code === null) {
          // ⚠️ **非 KuBuddy 信封**：/k8s-api/:clusterId/* 代理把请求原样转给 apiserver，
          // 返回的是**原生 Kubernetes JSON**（{ kind: 'NodeList', items: [...] }），
          // 没有 code 字段 ⇒ 不能按信封拆（否则整页取数静默失败、表格永远空）。
          // KuBuddy 自家端点的信封一定带 code ⇒ 用「有无 code」区分两者是安全的。
          return body;
        }
        if (code === Rc.SUCCESS) {
          return config.responseReturn === 'body' ? body : envelope.data;
        }
        // HTTP 200 + code 401 ⇒ 令牌过期（KuBuddy 的 OVERDUE 语义）
        if (code === Rc.OVERDUE) {
          await unauthorizedHandler?.();
        }
        throw new KubuddyApiError(
          code ?? Rc.ERROR,
          envelope?.message ?? '请求失败',
          envelope?.data,
        );
      }
      throw new KubuddyApiError(status, `HTTP ${status}`);
    },
    rejected: async (error) => {
      const status = error?.response?.status;
      // HTTP 401 ⇒ 令牌无效/过期
      if (status === 401) {
        await unauthorizedHandler?.();
      }
      // 归一 HTTP 失败（见 KubuddyHttpError 注释）：
      // 不保留 `response` 字段，否则 RequestClient 的 catch 会把它拆回裸响应体。
      if (typeof status === 'number') {
        throw new KubuddyHttpError(status, error?.response?.data);
      }
      throw error;
    },
  });

  return client;
}

/** 业务请求客户端：自动拆信封、抛 KubuddyApiError。 */
export const requestClient = createRequestClient(apiURL, {
  responseReturn: 'data',
  timeout: 30_000,
});

/** 裸请求客户端（不拆信封，用于文件下载等）。 */
export const baseRequestClient = new RequestClient({ baseURL: apiURL });
