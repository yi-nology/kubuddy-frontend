/**
 * 请求中间件的统一出口。
 *
 * 一次逻辑请求的链路（按执行顺序）：
 *
 * ```
 * traceId/开始时间 ──▶ 鉴权(透明续期 + Bearer) ──▶ [HTTP]
 *      ▲                                              │
 *      └── 失败：重试(仅 GET/HEAD，指数退避) ◀───────────┤
 *                                                     ▼
 *                                   信封拆解 + 失败归一 + 观测日志
 * ```
 *
 * 装配在 `src/api/request.ts`，这里只负责导出，便于单测单独引用。
 */
export { createAuthRequestInterceptor } from './auth';
export { logRequestOutcome } from './logging';
export type { RequestOutcome } from './logging';
export {
  createRetryInterceptor,
  RETRY_LIMITS,
  retryDelay,
  shouldRetry,
} from './retry';
export type { RetryOptions } from './retry';
export { attachTrace, elapsedMs, newRequestId, TRACE_HEADER } from './trace';
export type { TracedConfig } from './trace';
