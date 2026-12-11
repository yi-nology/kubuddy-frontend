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

/** 集群代理上「预期内」的拒绝状态码（凭据失效 / 无权限 / 资源不存在）。 */
const CLUSTER_PROXY_FAILURES = new Set([401, 403, 404]);

/** 是否集群代理路径（`/k8s-api/…` 或 `/k8s-proxy/…`）。 */
function isClusterProxyPath(url: string): boolean {
  return /(^|\/)(k8s-api|k8s-proxy)\//.test(url);
}

/**
 * 从错误对象里取**响应体**的 message（后端信封文案）。
 *
 * ⚠️ 不能直接用 `describeError(error).message`：
 * rejected 分支拿到的是**原始 axios error**，它的 message 是
 * "Request failed with status code 403"（框架文案），
 * 真正要判的「无权限访问集群 X 的资源 Y」在 `error.response.data.message` 里。
 * 归一后的 `KubuddyHttpError` 才把 body 的 message 提到 `.message` 上，
 * 但 rejected 分支是**先记日志再归一**，所以这里要自己取。
 */
function responseBodyMessage(error: unknown): string {
  const record = error as null | Record<string, unknown>;
  const response = record?.response as null | Record<string, unknown>;
  const data = response?.data as null | Record<string, unknown>;
  const message = data?.message;
  return typeof message === 'string' ? message : '';
}

/**
 * 是否「目标集群拒绝」型 403。
 *
 * 后端 `cluster-cache/direct` 走的是 `/api/**`，但它的 403 **不是 KuBuddy 的故障**：
 * 服务端把 apiserver 的 403 原样透传成
 * `无权限访问集群 <cid> 的资源 <resource>`（cluster_cache2.go:1131）。
 * 语义上与 `/k8s-api` 的 403 同类 —— 都是**目标集群**拒绝当前用户的读取，
 * 前端已按「无权限」分类并降级（禁用该数据源），页面本身是好的。
 *
 * 判据用**响应体文案**而不是路径：路径判据会把同族的
 * `/api/cluster.kuboard.cn/v4/cluster-cache/**` 全部吞掉（那里面混着真正的后端故障），
 * 文案判据只认「目标集群拒绝」这一种，不会误伤。
 */
function isTargetClusterDenial(status: number, error: unknown): boolean {
  if (status !== 403) return false;
  const message = responseBodyMessage(error);
  return /^无权限访问集群\s/.test(message);
}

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

    /*
     * 集群代理的 4xx 是**预期内的**拒绝 ⇒ 记 debug，不刷 error（用户决定：收敛成静默失败）。
     *
     * 来源：k8s 列表页的范围树会对每个集群预载一次
     * `/k8s-api/<clusterId>/api/v1/namespaces`。有的集群导入凭据已失效（apiserver 回
     * 原生 Status 401），或当前用户在该集群没有列名称空间的权限（403）——这不是
     * KuBuddy 的故障，页面本身已优雅降级（该集群在范围树里没有子节点）。此前按 error
     * 级打进控制台，等于每次打开列表页都刷一条红色错误，反而掩盖真正的故障。
     *
     * 只降级**集群代理路径**：`/api/**` 上的 4xx 仍按 error 记，避免吞掉真正的接口故障。
     * 原始数据仍在环形缓冲里（`__KUBUDDY_LOG__.dump()` 可取）。
     */
    if (
      CLUSTER_PROXY_FAILURES.has(outcome.status ?? -1) &&
      isClusterProxyPath(url)
    ) {
      log.debug(`集群代理拒绝 ${method} ${url} ${outcome.status}`, detail);
      return;
    }

    // 目标集群拒绝（后端透传的 apiserver 403）⇒ 同样属预期内，不刷 error。
    if (isTargetClusterDenial(outcome.status ?? -1, outcome.error)) {
      log.debug(`目标集群拒绝 ${method} ${url} 403`, detail);
      return;
    }

    log.error(`请求失败 ${method} ${url}`, detail);
  } catch {
    // 日志失败不影响请求结果
  }
}
