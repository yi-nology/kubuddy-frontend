/**
 * 幂等请求的自动重试中间件。
 *
 * 只做一件事：**读请求**在「网络层失败」或「网关级 5xx」时自动重发。
 * 这是 SPA 最常见的可用性缺口 —— 一次抖动就让整页表格空着，用户只能手动刷新。
 *
 * 边界（都是刻意的，别顺手放宽）：
 *   - 只重试 GET / HEAD（幂等）；POST/PUT/PATCH/DELETE **一律不重试**，
 *     否则一次网络超时可能变成两次真实写入；
 *   - 只重试「没有响应体」的错误（网络错误 / 超时）与 502 / 503 / 504；
 *     400 / 401 / 403 / 404 / 409 / 422 / 500 都不重试 —— 它们重发结果不变，
 *     只是把错误页推迟；
 *   - 不重试 `responseType: 'stream'`（已开始消费的流无法安全重放）；
 *   - 不重试已取消的请求（调用方主动 abort，重发等于无视取消）；
 *   - 调用方可用 `__noRetry: true` 单条关闭（该字段未声明进包的
 *     `RequestClientConfig`，TS 下需对 config 做一次结构断言）。
 *
 * 重试沿用**同一个** config ⇒ 沿用同一个 traceId 与开始时间：
 * 日志里一次逻辑请求的重试共用一条链路，总耗时也包含退避时间。
 */
import type { TracedConfig } from './trace';

import { createLogger } from '#/utils/logger';

const log = createLogger('api.retry');

/** 值得重试的 HTTP 状态（网关级，非业务级）。 */
const RETRYABLE_STATUS = new Set([502, 503, 504]);

/** 幂等方法。 */
const RETRYABLE_METHODS = new Set(['GET', 'HEAD']);

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 300;
const MAX_DELAY_MS = 3000;

export interface RetryOptions {
  /** 首次退避（毫秒），之后指数增长。 */
  baseDelayMs?: number;
  /** 最多重试几次（不含首发）。 */
  maxRetries?: number;
  /** 重发一个请求（由装配处注入，通常就是 client.instance）。 */
  reissue: (config: TracedConfig) => Promise<unknown>;
  /** 等待（测试注入）。 */
  sleep?: (ms: number) => Promise<void>;
}

/** 指数退避 + 抖动，避免故障瞬间所有客户端同时重试。 */
export function retryDelay(
  attempt: number,
  baseDelayMs = DEFAULT_BASE_DELAY_MS,
): number {
  const exponential = baseDelayMs * 2 ** Math.max(0, attempt - 1);
  const jitter = Math.random() * baseDelayMs * 0.5;
  return Math.min(MAX_DELAY_MS, Math.round(exponential + jitter));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** 是否应当重试这一次失败。 */
export function shouldRetry(
  config: TracedConfig | undefined,
  error: any,
  maxRetries: number,
): boolean {
  if (!config || config.__noRetry) return false;

  const method = String(config.method ?? 'get').toUpperCase();
  if (!RETRYABLE_METHODS.has(method)) return false;

  if (config.responseType === 'stream') return false;

  // 主动取消：不重发
  if (error?.code === 'ERR_CANCELED' || config.signal?.aborted) return false;

  if ((config.__retryCount ?? 0) >= maxRetries) return false;

  const status = error?.response?.status;
  if (typeof status === 'number') {
    return RETRYABLE_STATUS.has(status);
  }

  // 无响应 ⇒ 网络错误 / 超时 / 连接被重置
  return true;
}

/**
 * 生成响应拦截器的 rejected 处理器。
 *
 * ⚠️ **重发绝不能再走一遍本客户端**：那会让重发结果先被信封解包一次，
 * 解包后的数据再回到外层链、被信封拦截器**第二次**处理
 * （此时已经不是 AxiosResponse，`config` 为 undefined ⇒ 直接抛 TypeError）。
 * 所以：
 *   1. 重试循环写在本处理器**内部**（一次进入，多次尝试）；
 *   2. `reissue` 由装配处注入一个**不带任何拦截器**的传输实例，
 *      返回原始 AxiosResponse ⇒ 外层信封只处理一次，日志也只记一条。
 */
export function createRetryInterceptor(options: RetryOptions) {
  const {
    baseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxRetries = DEFAULT_MAX_RETRIES,
    reissue,
    sleep = defaultSleep,
  } = options;

  return async (error: any): Promise<unknown> => {
    const config = error?.config as TracedConfig | undefined;
    let lastError = error;
    if (!config) {
      throw lastError;
    }

    while (shouldRetry(config, lastError, maxRetries)) {
      const attempt = (config.__retryCount ?? 0) + 1;
      config.__retryCount = attempt;
      const delay = retryDelay(attempt, baseDelayMs);

      log.warn('读请求失败，准备重试', {
        attempt,
        delayMs: delay,
        maxRetries,
        method: String(config.method ?? 'get').toUpperCase(),
        status: lastError?.response?.status,
        traceId: config.__traceId,
        url: config.url,
      });

      await sleep(delay);

      try {
        return await reissue(config);
      } catch (retryError) {
        lastError = retryError;
      }
    }

    throw lastError;
  };
}

/** 供测试与观测：当前实现的上限常量。 */
export const RETRY_LIMITS = {
  baseDelayMs: DEFAULT_BASE_DELAY_MS,
  maxDelayMs: MAX_DELAY_MS,
  maxRetries: DEFAULT_MAX_RETRIES,
  retryableMethods: [...RETRYABLE_METHODS],
  retryableStatus: [...RETRYABLE_STATUS],
} as const;
