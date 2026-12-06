/**
 * 访问令牌的透明续期与「令牌失效」统一出口。
 *
 * 从 `request.ts` 原样搬出（含全部原版对齐注释），只修一处**已实测证实**的缺陷：
 *
 * ⚠️ 缺陷：续期客户端（`refreshClient`）**没有挂响应拦截器**，因此
 * `RequestClient.request()` 的 catch 会 `throw error.response.data`
 * ⇒ 续期得到 401 时，抛给这里的是**裸响应体** `{ code: 401, ... }`，
 * 而 `error.response` 恒为 undefined ⇒ 旧的判定
 * `if (error?.response?.status === 401)` **永远不成立**
 * ⇒ 续期彻底失效后既不回登录页、也不清令牌，用户停在一个所有接口都 401 的页面上。
 * 现在统一走 `isUnauthorizedError()`（三种形态都认）。
 */
import { useAppConfig } from '@kubuddy/hooks';
import { preferences } from '@kubuddy/preferences';
import { RequestClient } from '@kubuddy/request';
import { useAccessStore } from '@kubuddy/stores';

import { createLogger } from '#/utils/logger';

import { isUnauthorizedError } from './errors';

const log = createLogger('api.auth');

const { apiURL } = useAppConfig(import.meta.env, import.meta.env.PROD);

/** 续期接口路径。 */
export const REFRESH_PATH = '/api/login.kubuddy.cn/v4/login-refresh-token';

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
  REFRESH_PATH,
  '/api/login.kubuddy.cn/v4/login-todo-list',
]);

/** 续期节流窗口（毫秒）：上游是 `diff(tokenRefreshTime, 'minute') < 1`。 */
export const REFRESH_THROTTLE_MS = 60_000;

/**
 * 续期专用客户端：**只**加 Authorization / Accept-Language，不挂信封装拆解与
 * 续期拦截器（否则续期请求会再次触发续期）。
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

/** 令牌失效回调（由 store/auth 注册：清令牌 + 回登录页）。 */
let unauthorizedHandler: (() => Promise<void> | void) | null = null;

export function setUnauthorizedHandler(
  fn: (() => Promise<void> | void) | null,
): void {
  unauthorizedHandler = fn;
}

/** 进行中的登出（大量并发 401 只执行一次）。 */
let unauthorizedInFlight: null | Promise<void> = null;

/**
 * 触发一次「令牌失效」处理。
 *
 * ★ 这里做了合并：一个页面首屏可能并发 20+ 个请求，令牌过期时它们会同时 401。
 *   旧实现每个 401 都会调一次 handler ⇒ N 次 `resetAllStores()` + N 次
 *   `router.replace()`，轻则日志噪音，重则路由跳转互相打架。
 *   现在同一时刻只跑一次，其余等待同一个 promise。
 */
export async function notifyUnauthorized(reason: string): Promise<void> {
  const handler = unauthorizedHandler;
  if (!handler) {
    // 理论上不会发生（守卫会先实例化 auth store）；真发生也别静默假装处理过
    log.warn('令牌失效但尚未注册登出处理函数，本次不跳转', { reason });
    return;
  }
  if (unauthorizedInFlight) {
    log.debug('已有登出在进行，合并本次令牌失效', { reason });
    await unauthorizedInFlight;
    return;
  }

  log.warn('访问令牌失效，执行统一登出', { reason });
  const task = (async () => {
    try {
      await handler();
    } catch (error) {
      log.error('统一登出处理失败', error);
    }
  })();
  unauthorizedInFlight = task;
  try {
    await task;
  } finally {
    unauthorizedInFlight = null;
  }
}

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
export async function maybeRefreshToken(config: {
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
      const res: any = await refreshClient.post(REFRESH_PATH);
      const body = res?.data ?? {};
      const next = body?.data?.accessToken;
      if (next) {
        accessStore.setAccessToken(next);
      } else {
        log.warn('续期响应里没有 accessToken，保持当前令牌', {
          code: body?.code,
        });
      }
      // 上游：setTokenRefreshTime(dayjs(o.timestamp))；无 timestamp 时退回本地时钟，
      // 否则节流失效 ⇒ 每个请求都会续期一次。
      accessStore.setTokenRefreshTime(
        typeof body?.timestamp === 'string'
          ? body.timestamp
          : new Date().toISOString(),
      );
      log.debug('访问令牌已透明续期', { refreshed: Boolean(next) });
    } catch (error) {
      // ★ 关键修复：续期客户端抛的是**裸响应体**，没有 response 字段
      if (isUnauthorizedError(error)) {
        await notifyUnauthorized('refresh-token-401');
      } else {
        log.warn('续期失败（非令牌失效，保持当前会话）', error);
      }
    } finally {
      refreshing = null;
    }
  })();

  await refreshing;
}

/** 仅供测试：重置模块内状态。 */
export function __resetAuthRefreshState(): void {
  refreshing = null;
  unauthorizedInFlight = null;
  unauthorizedHandler = null;
}
