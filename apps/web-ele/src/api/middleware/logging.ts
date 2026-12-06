/**
 * 请求结果的统一日志口径（成功 / 慢请求 / 业务失败 / 传输失败）。
 *
 * 三个刻意的取舍：
 *   1. **成功只记 debug**：列表页一次三四十个请求，info 级会把控制台和缓冲都刷满；
 *   2. **慢请求记 warn**：这是用户感知最强的性能信号，值得默认可见；
 *   3. **不记响应体**：只记状态码、耗时、链路 id、错误摘要 —— 响应体可能是几 MB
 *      的 PodList，塞进日志只会把环形缓冲冲干净（要现场数据用 __KUBUDDY_LOG__.dump()）。
 */
import type { TracedConfig } from './trace';

import { createLogger, describeError, SLOW_THRESHOLD_MS } from '#/utils/logger';

const log = createLogger('api');

export interface RequestOutcome {
  /** 业务码（信封里的 code，仅业务失败时有）。 */
  businessCode?: number;
  config: TracedConfig;
  durationMs: number;
  error?: unknown;
  /** 是否成功（含业务失败判定）。 */
  ok: boolean;
  /** HTTP 状态码（拿不到时为 undefined，例如网络错误）。 */
  status?: number;
}

/** 记录一次请求结果。绝不抛异常。 */
export function logRequestOutcome(outcome: RequestOutcome): void {
  try {
    const method = String(outcome.config.method ?? 'get').toUpperCase();
    const url = String(outcome.config.url ?? '');
    const durationMs = Math.round(outcome.durationMs);
    const base = {
      businessCode: outcome.businessCode,
      durationMs,
      method,
      retries: outcome.config.__retryCount,
      status: outcome.status,
      traceId: outcome.config.__traceId,
      url,
    };

    if (outcome.ok) {
      if (durationMs >= SLOW_THRESHOLD_MS) {
        log.warn(`慢请求 ${method} ${url} ${durationMs}ms`, base);
      } else {
        log.debug(
          `${method} ${url} ${outcome.status ?? '-'} ${durationMs}ms`,
          base,
        );
      }
      return;
    }

    const { message, name } = describeError(outcome.error);
    const detail = { ...base, errorMessage: message, errorName: name };

    // 401 是正常会话生命周期，不该以 error 级计入「异常」；
    if (outcome.status === 401 || outcome.businessCode === 401) {
      log.warn(`请求被拒 ${method} ${url} 令牌失效`, detail);
      return;
    }
    log.error(`请求失败 ${method} ${url}`, detail);
  } catch {
    // 日志失败不影响请求结果
  }
}
