/**
 * 监控面板常量（真相源：原版 MetricsPanel-P7Qekb0Z.js / MetricsSourceHint-DCmhLQMk.js）。
 *
 * 本文件承载三件事，全部逐字对齐 bundle：
 *   ① i18n 中文块（面板 18 条 + 提示条 4 条，见下方 METRICS_TEXT / METRICS_HINT_TEXT）；
 *   ② PromQL 构造（原版 MetricsPanel 的 `B` / `V` 两个函数）；
 *   ③ 轮询/时间窗/样本环容量等硬编码常量。
 */

/** 图表数据点（metrics-server 与 prometheus 归一后同形）。 */
export interface MetricsSample {
  /** 序列标签；metrics-server 的 dashboard 路径恒为 {}。 */
  metric: Record<string, unknown>;
  /** 毫秒时间戳。 */
  ts_ms: number;
  /** 采样值：CPU = 核，内存 = 字节。 */
  value: number;
}

/** 指标种类。 */
export type MetricsMetric = 'cpu' | 'memory';

/** 监控目标类型（原版 buildPromql 支持 5 种；挂载点只收敛到 pod / node）。 */
export type MetricsTargetType =
  | 'daemonset'
  | 'deployment'
  | 'node'
  | 'pod'
  | 'statefulset';

/**
 * 探测状态（原版 promStatus / msStatus 的取值范围）。
 *
 * skipped 只在 Prometheus 命中时写给 msStatus（原版 `e.msStatus="skipped"`）。
 */
export type MetricsStatus =
  | 'empty'
  | 'error'
  | 'installed'
  | 'probing'
  | 'skipped'
  | 'unavailable';

/** 已解析的数据源（null = 都还没着落，面板显示探测页签）。 */
export type MetricsSource = 'metrics-server' | 'prometheus' | null;

/** metrics-scraper 负责存样本、metrics-server 只给实时点。 */
export type MetricsFlavor = 'metrics-scraper' | 'metrics-server' | null;

/** 轮询间隔：原版 setInterval(..., 3e4)。 */
export const POLL_INTERVAL_MS = 30_000;

/** 样本环容量：原版 `const de=60`。 */
export const SAMPLE_CAPACITY = 60;

/** 时间窗：原版 `pe()` —— end=现在、start=900 秒前、step=60s。 */
export function buildTimeWindow(): {
  end: string;
  start: string;
  step: string;
} {
  const now = new Date();
  return {
    end: now.toISOString(),
    start: new Date(now.getTime() - 900 * 1e3).toISOString(),
    step: '60s',
  };
}

/**
 * 容器级 PromQL（原版 MetricsPanel 的 `B`）。
 *
 * 逐字保留两个 `or` 分支：
 *   - 第一支取非 infra 容器（container!="" && container!="POD"）；
 *   - 第二支兜底取 cgroup 汇总容器（container=""）。
 */
function buildContainerPromql(input: {
  extraSelector?: string;
  metric: MetricsMetric;
  namespace: string;
  podSelector: string;
}): string {
  const extraSelector = input.extraSelector ?? '';
  const selector = `${input.podSelector},namespace="${input.namespace}"${extraSelector}`;
  if (input.metric === 'cpu') {
    return `sum(rate(container_cpu_usage_seconds_total{${selector},container!="",container!="POD"}[5m])) or max(rate(container_cpu_usage_seconds_total{${selector},container=""}[5m]))`;
  }
  return `sum(container_memory_working_set_bytes{${selector},container!="",container!="POD"}) or max(container_memory_working_set_bytes{${selector},container=""})`;
}

/**
 * 构造 PromQL（原版 MetricsPanel 的 `V`）。
 *
 * 逐字对齐的分支：
 *   pod            ⇒ pod="<name>"
 *   node           ⇒ instance=~"<name>.*"（cpu 排除 idle；内存用 MemTotal-MemAvailable）
 *   deployment/sts/ds ⇒ pod=~"<name>-.*" 且追加 <kind>="<name>"
 */
export function buildPromql(input: {
  metric: MetricsMetric;
  namespace?: string;
  targetName: string;
  targetType: MetricsTargetType;
}): string {
  const { metric, targetName, targetType } = input;
  if (targetType === 'pod') {
    const namespace = input.namespace || 'default';
    return buildContainerPromql({
      metric,
      namespace,
      podSelector: `pod="${targetName}"`,
    });
  }
  if (targetType === 'node') {
    const name = targetName;
    return metric === 'cpu'
      ? `sum(rate(node_cpu_seconds_total{instance=~"${name}.*",mode!="idle"}[5m]))`
      : `max(node_memory_MemTotal_bytes{instance=~"${name}.*"}) - max(node_memory_MemAvailable_bytes{instance=~"${name}.*"})`;
  }
  if (
    targetType === 'deployment' ||
    targetType === 'statefulset' ||
    targetType === 'daemonset'
  ) {
    const namespace = input.namespace || 'default';
    const name = targetName;
    // 原版：g = deployment|statefulset|daemonset（与 targetType **同名**映射，故直接复用）
    const kind = targetType;
    return buildContainerPromql({
      extraSelector: `,${kind}="${name}"`,
      metric,
      namespace,
      podSelector: `pod=~"${name}-.*"`,
    });
  }
  throw new Error(`buildPromql: unsupported targetType=${targetType}`);
}

/** 状态点 CSS 类名（原版 `P` 函数，五种）。 */
export function statusDotClass(status: MetricsStatus): string {
  switch (status) {
    case 'empty': {
      return 'metrics-panel-status-dot--empty';
    }
    case 'error': {
      return 'metrics-panel-status-dot--err';
    }
    case 'installed': {
      return 'metrics-panel-status-dot--ok';
    }
    case 'unavailable': {
      return 'metrics-panel-status-dot--none';
    }
    default: {
      return 'metrics-panel-status-dot--probing';
    }
  }
}

/**
 * 面板中文文案（原版 MetricsPanel zh resource，逐字 18 条）。
 *
 * 原版 key 名保留原样，便于与原 bundle 对照。
 */
export const METRICS_TEXT = {
  metricsErrorHint: '请检查服务状态与 RBAC 权限，刷新页面重试。',
  metricsErrInstallHint:
    '曲线数据不可用时，请安装 metrics-scraper 及 metrics-server 后刷新。',
  metricsHelpLink: '更多帮助请查看 kuboard.cn',
  metricsInstallMs: '一键安装 metrics-scraper 及 metrics-server',
  metricsInstallProm: '一键安装 Prometheus 套件',
  metricsMsDesc:
    'metrics-server 提供标准 metrics.k8s.io API（仅实时采样点）；metrics-scraper 负责存储最近采样点，装上它 KuBuddy 才能在刷新页面后仍画出 CPU/内存曲线。',
  metricsNoData: '暂无数据',
  metricsPromDesc:
    '推荐方案。一键安装 KuBuddy 资源层监控套件（Prometheus + Grafana），适用于任何 K8s 1.16+ 集群。',
  metricsRealtimeTip:
    'metrics-server 只提供最新一个采样点，本身没有历史数据。曲线由本页每 30 秒累积，刷新页面后从头开始。安装 Prometheus 或 metrics-scraper 才能获得服务端存储的历史曲线。',
  metricsRefresh: '刷新',
  metricsScraperCpu: 'CPU',
  metricsScraperMemory: '内存',
  metricsSourceMetricsScraper: 'metrics-scraper',
  metricsSourceMetricsServer: 'metrics-server',
  metricsSourcePrometheus: 'Prometheus',
  metricsStatusError: '错误',
  metricsStatusNotInstalled: '未安装',
  metricsStatusProbing: '探测中…',
} as const;

/** 提示条中文文案（原版 MetricsSourceHint zh resource，逐字 4 条）。 */
export const METRICS_HINT_TEXT = {
  historyHint:
    'metrics-server 只提供最新一个采样点，曲线由本页每 30 秒累积、刷新页面后重新从头开始。安装 Prometheus 套件或 metrics-scraper 后，曲线由服务端存储，刷新页面也不会丢。',
  historyTitle: '想要 30 分钟历史曲线？',
  installProm: '一键安装 Prometheus 套件',
  installScraper: '安装 metrics-scraper',
} as const;

/** CPU 图纵轴文案（原版 MetricsScraperChartCpu-Ceb3xFv5.js zh resource，逐字）。 */
export const METRICS_CHART_TEXT = {
  cpu: 'CPU（核）',
} as const;

/**
 * 内存图纵轴文案（原版 MetricsScraperChartMemory-FoXfRxy2.js zh resource：
 * `内存（{unit}）`，unit 由 memoryAxisScale 自适应给出）。
 */
export function memoryChartLabel(unit: string): string {
  return `内存（${unit}）`;
}

/** Prometheus 帮助链接（原版硬编码）。 */
export const METRICS_HELP_URL =
  'https://kuboard.cn/install/faq/metrics-server.html';
