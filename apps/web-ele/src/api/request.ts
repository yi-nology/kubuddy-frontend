/**
 * KuBuddy 请求层装配（唯一的客户端工厂）。
 *
 * 这个文件以前是 291 行的「上帝文件」：信封拆解、错误归一、令牌续期、客户端装配
 * 全挤在一起，且**没有任何日志**。现在按职责拆开，这里只负责"接线"：
 *
 * | 关注点 | 位置 |
 * | --- | --- |
 * | 信封 / 错误类型 / 令牌失效判定 | `api/errors.ts` |
 * | 透明续期 / 统一登出 | `api/auth-refresh.ts` |
 * | 链路 id 与耗时 | `api/middleware/trace.ts` |
 * | 幂等重试 | `api/middleware/retry.ts` |
 * | 观测日志 | `api/middleware/logging.ts` |
 * | 鉴权头 | `api/middleware/auth.ts` |
 *
 * 拦截器顺序（axios 请求拦截器是**后加先跑**、响应拦截器是**先加先跑**）：
 *
 *   trace(先跑，起点最早) → 鉴权(续期/Bearer) → [网络]
 *   → 重试(最先看到失败) → 信封 + 归一 + 日志
 *
 * 重试排在信封之前是有意的：重发成功的响应会继续流向信封拦截器，
 * 调用方拿到的仍是普通解包结果，而不是"重试中间件专属"的返回形态。
 */
import type { RequestClientOptions } from '@kubuddy/request';

import type { KubuddyResponse } from './errors';
import type { TracedConfig } from './middleware/trace';

import { useAppConfig } from '@kubuddy/hooks';
import { RequestClient } from '@kubuddy/request';

import { nowMs } from '#/utils/logger';

import { notifyUnauthorized, setUnauthorizedHandler } from './auth-refresh';
import {
  isClusterProxyAuthFailure,
  isKubernetesStatusBody,
  KubuddyApiError,
  KubuddyHttpError,
  normalizeHttpError,
  Rc,
} from './errors';
import { notifyForbidden } from './forbidden-handler';
import { notifyHttpError } from './http-error-handler';
import { createAuthRequestInterceptor } from './middleware/auth';
import { logRequestOutcome } from './middleware/logging';
import { createRetryInterceptor } from './middleware/retry';
import { attachTrace, elapsedMs } from './middleware/trace';

const { apiURL } = useAppConfig(import.meta.env, import.meta.env.PROD);

// 只放行 Helm 的同步成功码和提交 Release 操作的受理码。此处已经校验 HTTP 2xx。
function isHelmSuccess(
  url: string | undefined,
  method: string | undefined,
  code: number,
) {
  const path = url?.split('?', 1)[0] ?? '';
  if (!/^\/api\/helm\.ku(?:buddy|board)\.cn\/v4\//.test(path)) return false;
  if (code === 0) return true;
  if (code !== 202) return false;
  const release = path.split('/').slice(4);
  const [cluster, namespaces, ns, releases, name, action] = release;
  if (!cluster || namespaces !== 'namespaces' || !ns || releases !== 'releases')
    return false;
  switch (method?.toLowerCase()) {
    case 'delete':
    case 'put':
      return release.length === 5 && !!name;
    case 'post':
      return (
        release.length === 4 ||
        (release.length === 6 && !!name && action === 'rollback')
      );
    default:
      return false;
  }
}

/**
 * 建一个带完整中间件链的客户端。
 *
 * 导出是**可测性**用途：单测需要注入自定义 axios adapter 验证重试/解包链路；
 * 业务代码请一律用下面导出的 `requestClient` / `baseRequestClient`。
 */
export function createRequestClient(
  baseURL: string,
  options?: RequestClientOptions,
) {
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

  // ① 鉴权：透明续期 + Bearer + 语言（先加 ⇒ 后跑）
  client.addRequestInterceptor(createAuthRequestInterceptor());

  // ② 链路 id 与耗时起点（后加 ⇒ 先跑：耗时要把续期也算进去）
  client.addRequestInterceptor({
    fulfilled: (config) => attachTrace(config, nowMs),
  });

  /**
   * 重试专用传输实例：**不挂任何拦截器**。
   *
   * 重发若走 `client.instance`，重发结果会先被信封解包，再回到外层链被
   * **第二次**处理（拿到的不再是 AxiosResponse ⇒ `config` 为 undefined 崩溃）。
   * 用裸实例只发不解析，原始 AxiosResponse 交回外层，解包与日志都只发生一次。
   *
   * 请求头（Authorization / Accept-Language / 链路 id）随 config 复用，
   * 因此这里不需要再挂鉴权拦截器。
   */
  const transport = new RequestClient({
    adapter: options?.adapter,
    baseURL,
    paramsSerializer: 'repeat',
    timeout: options?.timeout ?? 10_000,
  });

  // ③ 重试：只处理读请求的抖动（先加 ⇒ 失败时最先被调用）
  client.addResponseInterceptor({
    rejected: createRetryInterceptor({
      reissue: (config) => transport.instance(config as any),
    }),
  });

  // ④ 信封拆解 + 失败归一 + 观测
  client.addResponseInterceptor({
    fulfilled: async (response) => {
      const { config, data: body, status } = response as any;
      const traced = (config ?? {}) as TracedConfig;
      const durationMs = elapsedMs(traced, nowMs);

      if (config.responseReturn === 'raw') {
        logRequestOutcome({ config: traced, durationMs, ok: true, status });
        return response;
      }

      if (status >= 200 && status < 300) {
        const envelope = body as KubuddyResponse;
        const code = envelope?.code;
        // ⚠️ 原生 Kubernetes **Status 体**（apiserver 错误）也带 `code`（如 401），
        // 但它不是 KuBuddy 信封 ⇒ 必须走下面这条「非信封」分支，否则
        // apiserver 的 401 会被当成会话失效（43 实测：坏集群把用户踢出登录）。
        if (
          code === undefined ||
          code === null ||
          isKubernetesStatusBody(body)
        ) {
          // ⚠️ **非 KuBuddy 信封**：/k8s-api/:clusterId/* 代理把请求原样转给 apiserver，
          // 返回的是**原生 Kubernetes JSON**（{ kind: 'NodeList', items: [...] }），
          // 没有 code 字段 ⇒ 不能按信封拆（否则整页取数静默失败、表格永远空）。
          // KuBuddy 自家端点的信封一定带 code ⇒ 用「有无 code」区分两者是安全的。
          logRequestOutcome({ config: traced, durationMs, ok: true, status });
          return body;
        }
        if (
          code === Rc.SUCCESS ||
          isHelmSuccess(config.url, config.method, code)
        ) {
          logRequestOutcome({ config: traced, durationMs, ok: true, status });
          return config.responseReturn === 'body' ? body : envelope.data;
        }

        const error = new KubuddyApiError(
          code ?? Rc.ERROR,
          envelope?.message ?? '请求失败',
          envelope?.data,
        );
        logRequestOutcome({
          businessCode: code,
          config: traced,
          durationMs,
          error,
          ok: false,
          status,
        });
        // HTTP 200 + code 401 ⇒ 令牌过期（KuBuddy 的 OVERDUE 语义）
        if (code === Rc.OVERDUE) {
          await notifyUnauthorized('envelope-401');
        }
        throw error;
      }

      const error = new KubuddyApiError(status, `HTTP ${status}`);
      logRequestOutcome({
        config: traced,
        durationMs,
        error,
        ok: false,
        status,
      });
      throw error;
    },
    rejected: async (error) => {
      const status = error?.response?.status;
      const traced = (error?.config ?? {}) as TracedConfig;

      logRequestOutcome({
        config: traced,
        durationMs: elapsedMs(traced, nowMs),
        error,
        ok: false,
        status,
      });

      // HTTP 401 ⇒ 令牌无效/过期。
      // ⚠️ 例外：**集群侧 401**（/k8s-api 代理把 apiserver 的原生 Status 401 原样带回）
      // 表示「该集群的导入凭据失效」，与本控制台会话无关。旧实现不加区分地清令牌，
      // 于是一个集群凭据坏掉 ⇒ 用户在任何 k8s 列表页（会探测所有集群的名称空间）被踢回登录页。
      if (
        status === 401 &&
        !isClusterProxyAuthFailure(traced?.url, error?.response?.data)
      ) {
        await notifyUnauthorized('http-401');
      }
      // HTTP 403 ⇒ 原版弹「权限不足」warning 提示（按响应体 data.required 拼文案）。
      // 原版在 `uv(e)`：`r && !a && uv(n)`（a = config.ignoreError）⇒ 403 一律弹。
      // 复刻此前 403 **完全静默**（列表页 catch 吞掉）⇒ 纯增量补，不会双弹。
      if (status === 403) {
        notifyForbidden(error?.response?.data);
      }
      // 其它状态码 / 超时 / 网络错误 ⇒ 原版 `uv(e)` + `ra(e,t)` 的全局错误 toast。
      // 由 `config.ignoreError` 关闭（原版同名开关）；没显式关闭时由弹窗实现决定
      // 是否让位（页面自己弹了错误提示就不重复弹，见 utils/error-toast-claim.ts）。
      if (!traced?.ignoreError) {
        notifyHttpError({
          body: error?.response?.data,
          message:
            typeof error?.message === 'string' ? error.message : undefined,
          status: typeof status === 'number' ? status : undefined,
        });
      }
      // 归一 HTTP 失败（见 KubuddyHttpError 注释）：
      // 不保留 `response` 字段，否则 RequestClient 的 catch 会把它拆回裸响应体。
      if (typeof status === 'number') {
        throw normalizeHttpError(status, error?.response?.data);
      }
      throw error;
    },
  });

  return client;
}

/** 业务请求客户端：自动拆信封、抛 KubuddyApiError、带重试与观测。 */
export const requestClient = createRequestClient(apiURL, {
  responseReturn: 'data',
  timeout: 30_000,
});

/**
 * 裸请求客户端（不拆信封，用于文件下载等需要原始 Response 的场景）。
 *
 * ⚠️ 它以前是**裸的**：没有 Authorization、没有超时，谁用谁踩坑（请求必然 401
 * 或永远挂着）。现在补齐同一套鉴权头与超时 —— 即使当前没有调用方，
 * 也不该在仓库里留一个"看起来能用、其实必然失败"的实例。
 */
export const baseRequestClient = new RequestClient({
  baseURL: apiURL,
  timeout: 30_000,
});

baseRequestClient.addRequestInterceptor(createAuthRequestInterceptor());
baseRequestClient.addRequestInterceptor({
  fulfilled: (config) => attachTrace(config, nowMs),
});

export type { KubuddyResponse };
export { KubuddyApiError, KubuddyHttpError, Rc, setUnauthorizedHandler };
