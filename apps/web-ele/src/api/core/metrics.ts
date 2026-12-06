/**
 * 集群监控取数（对齐原版 metrics-server-controller-CJMjB2QQ.js + MetricsPanel 内的 q 对象）。
 *
 * 路由前缀取自后端 canonical 路由
 * （/Users/zhangyi/kuboard/kubuddy-service/router/routes.golden.txt:51,56）：
 *   GET /api/cluster.kuboard.cn/v4/cluster-cache/metrics-server/nodes
 *   GET .../metrics-server/pods
 *   GET .../metrics-server/dashboard
 *   GET .../prometheus/location
 *   GET .../prometheus/query-range
 * （kubuddy.cn 是后端 alias 中间件映射的别名域，canonical 仍是 kuboard.cn。）
 *
 * 后端失败时**仍是 HTTP 200**，错误装在 data.errorCode 里
 * （MS_NOT_FOUND / MS_FORBIDDEN / MS_QUERY_ERROR / PROM_NOT_FOUND / PROM_UNREACHABLE /
 * PROM_QUERY_ERROR）⇒ 调用方必须自己判 errorCode，不能只 try/catch。
 */
import type {
  MetricsMetric,
  MetricsSample,
  MetricsTargetType,
} from '#/constants/metrics';

import { requestClient } from '#/api/request';
import { parseCPU, parseMemory } from '#/utils/quantity';

const BASE = '/api/cluster.kuboard.cn/v4/cluster-cache';

/** 后端错误体（HTTP 200 + data.errorCode）。 */
export interface MetricsErrorPayload {
  clusterId?: string;
  errorCode: string;
  message?: string;
}

/** metrics-server/nodes 与 /pods 的 data（原版实测形态）。 */
export interface MetricsRawResponse {
  apiVersion?: string;
  clusterId?: string;
  errorCode?: string;
  message?: string;
  /** 原始 NodeList / PodMetricsList（键序已由后端保真）。 */
  response?: any;
}

/** metrics-server/dashboard 的 data（metric 恒为 {}，cpu 已由后端 /1000）。 */
export interface MetricsDashboardResponse extends MetricsErrorPayload {
  metric?: string;
  series?: MetricsSample[];
  targetType?: string;
}

/** prometheus/location 的 data（无 Prometheus 时 data 键缺席 ⇒ undefined）。 */
export interface PrometheusLocation {
  clusterId?: string;
  name: string;
  namespace: string;
  port: number | string;
  proxyPath: string;
}

/** prometheus/query-range 的 data。 */
export interface PromQueryRangeResponse extends MetricsErrorPayload {
  end?: string;
  query?: string;
  series?: MetricsSample[];
  start?: string;
  step?: string;
}

/** GET metrics-server/nodes。 */
export function metricsServerNodes(clusterId: string) {
  return requestClient.get<MetricsRawResponse>(`${BASE}/metrics-server/nodes`, {
    params: { clusterId },
  });
}

/** GET metrics-server/pods（name 可选）。 */
export function metricsServerPods(
  clusterId: string,
  namespace: string,
  name?: string,
) {
  return requestClient.get<MetricsRawResponse>(`${BASE}/metrics-server/pods`, {
    params: { clusterId, name, namespace },
  });
}

/** GET metrics-server/dashboard。 */
export function metricsServerDashboard(
  clusterId: string,
  namespace: string,
  name: string,
  targetType: MetricsTargetType,
  metric: MetricsMetric,
) {
  return requestClient.get<MetricsDashboardResponse>(
    `${BASE}/metrics-server/dashboard`,
    { params: { clusterId, metric, name, namespace, targetType } },
  );
}

/** GET prometheus/location。 */
export function prometheusLocation(clusterId: string) {
  return requestClient.get<PrometheusLocation | undefined>(
    `${BASE}/prometheus/location`,
    { params: { clusterId } },
  );
}

/** GET prometheus/query-range。 */
export function prometheusQueryRange(
  clusterId: string,
  query: string,
  start: string,
  end: string,
  step = '60s',
) {
  return requestClient.get<PromQueryRangeResponse>(
    `${BASE}/prometheus/query-range`,
    { params: { clusterId, end, query, start, step } },
  );
}

// ---------------------------------------------------------------------------
// 原始 metric 对象 ⇒ 图表序列（逐字移植 metrics-server-controller 的 M / v / S / D / w）
// ---------------------------------------------------------------------------

/** 时间戳解析：解析失败回落 fallback（原版 `u`）。 */
function parseTimestamp(value: unknown, fallback: number): number {
  if (!value) return fallback;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 节点 CPU 序列（原版 `M`）。 */
export function buildNodeCpuSeries(
  items: any[] | undefined,
  nodeName?: string,
): MetricsSample[] {
  const list = nodeName
    ? (items ?? []).filter((n) => n.metadata?.name === nodeName)
    : items;
  if (!list || list.length === 0) return [];
  const now = Date.now();
  const out: MetricsSample[] = [];
  for (const node of list) {
    const name = node.metadata?.name;
    const tsMs = parseTimestamp(node.timestamp, now);
    const value = parseCPU(node.usage?.cpu);
    out.push({ metric: { node: name || '?' }, ts_ms: tsMs, value });
  }
  return out;
}

/** 节点内存序列（原版 `v`）。 */
export function buildNodeMemorySeries(
  items: any[] | undefined,
  nodeName?: string,
): MetricsSample[] {
  const list = nodeName
    ? (items ?? []).filter((n) => n.metadata?.name === nodeName)
    : items;
  if (!list || list.length === 0) return [];
  const now = Date.now();
  const out: MetricsSample[] = [];
  for (const node of list) {
    const name = node.metadata?.name;
    const tsMs = parseTimestamp(node.timestamp, now);
    const value = parseMemory(node.usage?.memory);
    out.push({ metric: { node: name || '?' }, ts_ms: tsMs, value });
  }
  return out;
}

/** PodMetrics ⇒ 容器用量归一（原版 `w`）。 */
export function normalizePodMetricsResponse(
  data: MetricsRawResponse | undefined,
): any[] {
  if (!data || data.errorCode || !data.response) return [];
  const response = data.response;
  if (Array.isArray(response.items)) return response.items;
  // 单个 PodMetrics 对象（非 List）也要能画
  if (
    response.metadata ||
    response.containers ||
    response.kind === 'PodMetrics'
  ) {
    return [
      {
        containers: response.containers,
        metadata: response.metadata,
        timestamp: response.timestamp,
      },
    ];
  }
  return [];
}

/** 单 Pod CPU = 容器求和（原版 `l`）。 */
function podCpu(item: any): number {
  if (item.containers && item.containers.length > 0) {
    let total = 0;
    for (const container of item.containers) {
      total += parseCPU(container.usage?.cpu);
    }
    return total;
  }
  return parseCPU(item.usage?.cpu);
}

/** 单 Pod 内存 = 容器求和（原版 `p`）。 */
function podMemory(item: any): number {
  if (item.containers && item.containers.length > 0) {
    let total = 0;
    for (const container of item.containers) {
      total += parseMemory(container.usage?.memory);
    }
    return total;
  }
  return parseMemory(item.usage?.memory);
}

/** Pod CPU 序列（原版 `S`）：给定 podName 取单点，否则整命名空间求和。 */
export function buildPodCpuSeries(
  items: any[] | undefined,
  namespace: string,
  podName?: string,
): MetricsSample[] {
  if (!items || items.length === 0) return [];
  const now = Date.now();
  if (podName) {
    const one = items.find((it) => it.metadata?.name === podName);
    if (!one) return [];
    return [
      {
        metric: { namespace: namespace || '', pod: podName },
        ts_ms: parseTimestamp(one.timestamp, now),
        value: podCpu(one),
      },
    ];
  }
  let total = 0;
  let tsMs = now;
  for (const item of items) {
    total += podCpu(item);
    tsMs = parseTimestamp(item.timestamp, tsMs);
  }
  return [
    { metric: { namespace: namespace || '' }, ts_ms: tsMs, value: total },
  ];
}

/** Pod 内存序列（原版 `D`）。 */
export function buildPodMemorySeries(
  items: any[] | undefined,
  namespace: string,
  podName?: string,
): MetricsSample[] {
  if (!items || items.length === 0) return [];
  const now = Date.now();
  if (podName) {
    const one = items.find((it) => it.metadata?.name === podName);
    if (!one) return [];
    return [
      {
        metric: { namespace: namespace || '', pod: podName },
        ts_ms: parseTimestamp(one.timestamp, now),
        value: podMemory(one),
      },
    ];
  }
  let total = 0;
  let tsMs = now;
  for (const item of items) {
    total += podMemory(item);
    tsMs = parseTimestamp(item.timestamp, tsMs);
  }
  return [
    { metric: { namespace: namespace || '' }, ts_ms: tsMs, value: total },
  ];
}
