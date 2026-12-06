/**
 * 请求链路标识（traceId）与耗时锚点。
 *
 * 存在的意义：一条失败日志如果只有「请求失败」，排查时无法把同一逻辑请求的
 * 重试、续期、最终失败串起来。这里给每个请求一个短 id 并随请求头下发给后端，
 * 前后端日志可按同一个 id 对齐。
 */
/** 链路 id 请求头（后端若打印可对齐）。 */
export const TRACE_HEADER = 'X-Request-Id';

/**
 * 挂在 axios config 上的扩展字段。
 *
 * axios 会原样保留 config 上的自定义字段并传给重试，因此这里是「请求级元数据」
 * 的合法载体。
 *
 * ⚠️ 刻意用**结构型**而不是 `import type { InternalAxiosRequestConfig } from 'axios'`：
 * 应用包（apps/web-ele）并不直接依赖 axios（依赖在 `@kubuddy/request` 包里），
 * 直接引它的类型会在 vue-tsc 下报 TS2307（Cannot find module 'axios'）。
 * 这里只需要「有几个字段可读写」，不需要 axios 的完整声明。
 */
export interface TracedConfig {
  /** 其余 axios 配置项透传（headers / params / data …）。 */
  [key: string]: any;
  /** 本次请求的链路 id。 */
  __traceId?: string;
  /** 请求开始时间（performance.now）。 */
  __startedAt?: number;
  /** 已重试次数。 */
  __retryCount?: number;
  /** 置 true 关闭本请求的自动重试。 */
  __noRetry?: boolean;
}

let counter = 0;

/** 生成一个短链路 id（不依赖 crypto，可在任何环境下工作）。 */
export function newRequestId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  counter = (counter + 1) % 1_000_000;
  return `kb-${Date.now().toString(36)}-${counter.toString(36)}-${random}`;
}

/**
 * 给请求打上 traceId 与开始时间。
 *
 * 幂等：重试时 config 会被复用，此时**保留**原 id 与起点，
 * 这样「一次逻辑请求的重试」在日志里共用同一个 id 和同一段总耗时。
 */
export function attachTrace<T extends TracedConfig>(
  config: T,
  now: () => number,
): T {
  if (!config.__traceId) {
    config.__traceId = newRequestId();
  }
  if (config.__startedAt === undefined) {
    config.__startedAt = now();
  }
  // 泛型 T 只能通过约束类型访问索引签名，故此处落回 TracedConfig 再操作
  const target = config as TracedConfig;
  target.headers = target.headers ?? {};
  // 不要覆盖调用方显式指定的 trace（例如透传上游链路）
  if (!target.headers[TRACE_HEADER]) {
    target.headers[TRACE_HEADER] = target.__traceId;
  }
  return config;
}

/** 距请求开始的毫秒数（没有起点时返回 0）。 */
export function elapsedMs(
  config: TracedConfig | undefined,
  now: () => number,
): number {
  const startedAt = config?.__startedAt;
  if (typeof startedAt !== 'number') return 0;
  return Math.max(0, now() - startedAt);
}
