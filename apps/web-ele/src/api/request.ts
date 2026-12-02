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

/**
 * 透明续期的跳过名单（不含 query，只比路径）。
 *
 * 逐字对齐上游 `K$`（原版 bundle `index-8E-ewyVQ.js` off≈1599791）的排除条件：
 * 登录、待办列表、`/api/anonymous.*` 前缀。**复刻端追加两条**：
 *   - `login-refresh-token` 自身：上游续期用的是**另建的 axios 实例**（只挂
 *     Authorization 拦截器）⇒ 天然不会递归；复刻端续期走独立的裸客户端，
 *     这里再加一道判等，防未来改回 requestClient 时静默递归；
 *   - `login-password-policy` 不跳过（上游也没跳）。
 */
const REFRESH_SKIP_PATHS = new Set([
  '/api/login.kubuddy.cn/v4/login',
  '/api/login.kubuddy.cn/v4/login-refresh-token',
  '/api/login.kubuddy.cn/v4/login-todo-list',
]);

/** 续期节流窗口（毫秒）：上游是 `diff(tokenRefreshTime, 'minute') < 1`。 */
const REFRESH_THROTTLE_MS = 60_000;

/**
 * 续期专用客户端：**只**加 Authorization / Accept-Language，不挂本模块的信封
 * 拆解与续期拦截器（否则续期请求会再次触发续期）。
 */
const refreshClient = new RequestClient({ baseURL: apiURL, timeout: 15_000 });
refreshClient.addRequestInterceptor({
  fulfilled: async (config) => {
    const token = useAccessStore().accessToken;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    config.headers['Accept-Language'] = preferences.app.locale;
    return config;
  },
});

/** 进行中的续期（并发请求共用一次；上游会并发打 N 次，结果等价）。 */
let refreshing: null | Promise<void> = null;

/**
 * 请求前透明续期当前令牌（对齐上游 axios 请求拦截器里的 `K$`）。
 *
 * 触发条件（全满足）：有令牌 ⇒ 不在跳过名单 ⇒ 距上次续期 ≥ 1 分钟。
 * 成功：覆盖 accessToken ＋ 用**信封的 timestamp** 重置节流基准；
 * 401：走统一的令牌失效处理（清态回登录页）。
 *
 * ⚠️ 与上游唯一的实现差异：上游用拼好的整条 URL 判「事件列表」那条
 * （`...cluster-cache?pageSize=50&apiGroup=&resource=events&namespaced=true&...`），
 * 而本仓 requestClient 把 query 放在 `config.params` 里 ⇒ 这里改成按
 * `params.resource === 'events'` 精确判等（语义等价，且不会误伤其它 cluster-cache 请求）。
 */
async function maybeRefreshToken(config: {
  params?: any;
  url?: string;
}): Promise<void> {
  const accessStore = useAccessStore();
  if (!accessStore.accessToken) {
    return;
  }
  const path = String(config.url ?? '');
  if (
    REFRESH_SKIP_PATHS.has(path) ||
    path.startsWith('/api/anonymous.kubuddy.cn/')
  ) {
    return;
  }
  if (config.params?.resource === 'events') {
    return;
  }
  const last = accessStore.tokenRefreshTime;
  if (last && Date.now() - new Date(last).getTime() < REFRESH_THROTTLE_MS) {
    return;
  }
  if (refreshing) {
    await refreshing;
    return;
  }
  refreshing = (async () => {
    try {
      const res: any = await refreshClient.post(
        '/api/login.kubuddy.cn/v4/login-refresh-token',
      );
      const body = res?.data ?? {};
      const next = body?.data?.accessToken;
      if (next) {
        accessStore.setAccessToken(next);
      }
      // 上游：setTokenRefreshTime(dayjs(o.timestamp))；无 timestamp 时退回本地时钟，
      // 否则节流失效 ⇒ 每个请求都会续期一次。
      accessStore.setTokenRefreshTime(
        typeof body?.timestamp === 'string'
          ? body.timestamp
          : new Date().toISOString(),
      );
    } catch (error: any) {
      if (error?.response?.status === 401) {
        await unauthorizedHandler?.();
      }
    } finally {
      refreshing = null;
    }
  })();
  await refreshing;
}

function createRequestClient(baseURL: string, options?: RequestClientOptions) {
  const client = new RequestClient({
    ...options,
    baseURL,
    // 数组参数一律序列化成**重复同名参数**（`uid=a&uid=b`）。
    //
    // ⚠️ 这不是可有可无的样式选择：后端（hertz）对 `?uid=a&uid=b` 的切片绑定
    // 只认重复参数形态：
    //   - axios 默认会发 `uid[]=a` ⇒ 后端报
    //     「Required parameter 'uid' is not present.」（本轮 43 实测复现：
    //     删除访问密钥 400）；
    //   - 上游 SPA 用的是 `arrayFormat: 'comma'`（`uid=a,b`），Java Spring 会把
    //     逗号串自动拆成 List ⇒ 上游能过；复刻端的 Go 后端不拆 ⇒ 必须用 repeat。
    // ⇒ 该差异是「后端绑定的实现事实」，不是随意偏差。
    paramsSerializer: 'repeat',
  });

  // 请求头：Bearer 令牌 + 语言
  client.addRequestInterceptor({
    fulfilled: async (config) => {
      // 透明续期：先续期，再取（可能已被覆盖的）令牌
      await maybeRefreshToken(config as any);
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
