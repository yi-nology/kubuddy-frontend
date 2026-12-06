/**
 * 监控面板状态机（逐字移植原版 MetricsPanel-P7Qekb0Z.js 的 `Se` 组合函数）。
 *
 * 三级回落：
 *   1. Prometheus（prometheus/location 有值 + query-range 有序列）⇒ resolvedSource='prometheus'
 *   2. metrics-scraper（metrics-server/dashboard 有 series）⇒ resolvedSource='metrics-server' + msFlavor='metrics-scraper'
 *   3. metrics-server（nodes/pods 原始实时点）⇒ resolvedSource='metrics-server' + msFlavor='metrics-server'
 *
 * 原版细节全部保留：
 *   - 30s 轮询；四个 prop 变更时 reset 并立刻重探；
 *   - 是否续轮询的判定 `shouldContinue`；
 *   - metrics-server 只有最新一个采样点 ⇒ 60 点环内累积（刷新页面从头开始）；
 *   - 命中 Prometheus 时 **直接 return，跳过定时器调度**（原版如此，勿"修"）。
 */
import type {
  MetricsFlavor,
  MetricsSample,
  MetricsSource,
  MetricsStatus,
  MetricsTargetType,
} from '#/constants/metrics';

import { computed, onBeforeUnmount, reactive, toRefs, watch } from 'vue';

import {
  buildNodeCpuSeries,
  buildNodeMemorySeries,
  buildPodCpuSeries,
  buildPodMemorySeries,
  metricsServerDashboard,
  metricsServerNodes,
  metricsServerPods,
  normalizePodMetricsResponse,
  prometheusLocation,
  prometheusQueryRange,
} from '#/api/core/metrics';
import {
  buildPromql,
  buildTimeWindow,
  POLL_INTERVAL_MS,
  SAMPLE_CAPACITY,
} from '#/constants/metrics';

export interface MetricsPanelParams {
  clusterId: string;
  namespace: string;
  targetName: string;
  targetType: MetricsTargetType;
}

interface MetricsPanelState {
  firstLoad: boolean;
  loading: boolean;
  msCpuSamples: MetricsSample[];
  msError: string | undefined;
  msFlavor: MetricsFlavor;
  msItems: any[] | undefined;
  msMemSamples: MetricsSample[];
  msNodeItems: any[] | undefined;
  msStatus: MetricsStatus;
  promCpuSeries: MetricsSample[];
  promError: string | undefined;
  promMemSeries: MetricsSample[];
  promStatus: MetricsStatus;
  resolvedSource: MetricsSource;
}

/**
 * 60 点样本环（原版 `fe`）。
 *
 * 去重键 = `type|ts_ms|JSON.stringify(metric)`；
 * 追加后按 ts_ms 升序排序；超过容量时从头部截断**并同步删除去重键**（否则键集合无限增长）。
 */
function createSampleRing(capacity: number = SAMPLE_CAPACITY) {
  const seen = new Set<string>();
  const keyOf = (sample: MetricsSample, type: string) =>
    `${type}|${sample.ts_ms}|${JSON.stringify(sample.metric)}`;
  return {
    append(target: MetricsSample[], incoming: MetricsSample[], type = '') {
      if (!incoming || incoming.length === 0) return;
      for (const sample of incoming) {
        if (sample === null || sample === undefined) continue;
        if (typeof sample.value !== 'number') continue;
        const key = keyOf(sample, type);
        if (seen.has(key)) continue;
        seen.add(key);
        target.push(sample);
      }
      target.sort((a, b) => a.ts_ms - b.ts_ms);
      if (target.length > capacity) {
        const dropped = target.splice(0, target.length - capacity);
        for (const sample of dropped) seen.delete(keyOf(sample, type));
      }
    },
    reset() {
      seen.clear();
    },
  };
}

export function useMetricsPanel(params: () => MetricsPanelParams) {
  const state = reactive<MetricsPanelState>({
    firstLoad: true,
    loading: false,
    msCpuSamples: [],
    msError: undefined,
    msFlavor: null,
    msItems: undefined,
    msMemSamples: [],
    msNodeItems: undefined,
    msStatus: 'probing',
    promCpuSeries: [],
    promError: undefined,
    promMemSeries: [],
    promStatus: 'probing',
    resolvedSource: null,
  });

  const ring = createSampleRing();
  let timer: ReturnType<typeof setInterval> | undefined;
  /**
   * 组件已卸载。
   *
   * ⚠️ 没有它就会出现**僵尸轮询**：卸载时 `stopPolling()` 把 timer 清成 undefined，
   * 但此刻可能正有一次 `refresh()` 卡在 await 上；它回来后看到 `timer === undefined`
   * 就又 setInterval 一个新的 —— 这个新定时器**再也没人清**，页面切走后仍每 30s
   * 打一次 metrics-server。所以卸载后既不能续排，也不能继续跑。
   */
  let disposed = false;

  function stopPolling() {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  /** 是否继续轮询（原版 `r`）。 */
  function shouldContinue(): boolean {
    if (state.resolvedSource === 'metrics-server') return false;
    if (state.resolvedSource !== null) return true;
    return state.promStatus !== 'probing' && state.msStatus !== 'probing';
  }

  /** 重置全部状态（原版 `v`）。 */
  function resetState() {
    state.resolvedSource = null;
    state.promStatus = 'probing';
    state.msStatus = 'probing';
    state.msFlavor = null;
    state.promCpuSeries = [];
    state.promMemSeries = [];
    state.promError = undefined;
    state.msError = undefined;
    state.msItems = undefined;
    state.msNodeItems = undefined;
    state.msCpuSamples = [];
    state.msMemSamples = [];
    ring.reset();
    state.firstLoad = true;
    state.loading = false;
    stopPolling();
  }

  /** 探测 Prometheus（原版 `w`）。 */
  async function probePrometheus(input: MetricsPanelParams) {
    let location;
    try {
      location = await prometheusLocation(input.clusterId);
    } catch {
      state.promStatus = 'unavailable';
      return;
    }
    if (!location) {
      state.promStatus = 'unavailable';
      return;
    }

    let cpuState: 'empty' | 'fail' | 'ok' = 'fail';
    let memState: 'empty' | 'fail' | 'ok' = 'fail';
    const window = buildTimeWindow();
    const errors: string[] = [];

    try {
      const data = await prometheusQueryRange(
        input.clusterId,
        buildPromql({
          metric: 'cpu',
          namespace: input.namespace,
          targetName: input.targetName,
          targetType: input.targetType,
        }),
        window.start,
        window.end,
        window.step,
      );
      if (data?.errorCode) {
        // 原版模板：`CPU: ${code} ${message||""}`（无 message 时留一个尾空格，照抄）
        errors.push(`CPU: ${data.errorCode} ${data.message || ''}`);
      } else {
        state.promCpuSeries = data?.series || [];
        cpuState = state.promCpuSeries.length > 0 ? 'ok' : 'empty';
      }
    } catch (error) {
      errors.push(`CPU: ${(error as Error)?.message || 'unknown'}`);
    }

    try {
      const data = await prometheusQueryRange(
        input.clusterId,
        buildPromql({
          metric: 'memory',
          namespace: input.namespace,
          targetName: input.targetName,
          targetType: input.targetType,
        }),
        window.start,
        window.end,
        window.step,
      );
      if (data?.errorCode) {
        errors.push(`MEMORY: ${data.errorCode} ${data.message || ''}`);
      } else {
        state.promMemSeries = data?.series || [];
        memState = state.promMemSeries.length > 0 ? 'ok' : 'empty';
      }
    } catch (error) {
      errors.push(`MEMORY: ${(error as Error)?.message || 'unknown'}`);
    }

    if (
      cpuState === 'ok' ||
      memState === 'ok' ||
      (cpuState === 'empty' && memState === 'empty')
    ) {
      state.promStatus = 'installed';
      if (errors.length > 0) state.promError = errors.join(' · ');
    } else {
      state.promStatus = 'error';
      state.promError =
        errors.length > 0 ? errors.join(' · ') : 'Prometheus query failed';
    }
  }

  /**
   * 探测 metrics-scraper（原版 `$`，返回「是否已处理完、无需再走 metrics-server」）。
   *
   * 语义：dashboard 有任一指标有序列 ⇒ 命中 metrics-scraper；
   * 两个指标都 MS_NOT_FOUND ⇒ 返回 false 让上层继续用 metrics-server 原始点；
   * 其它 errorCode ⇒ 记错误并返回 true（不再回落）。
   */
  async function probeDashboard(input: MetricsPanelParams): Promise<boolean> {
    let cpuData;
    let memData;
    try {
      [cpuData, memData] = await Promise.all([
        metricsServerDashboard(
          input.clusterId,
          input.namespace || '',
          input.targetName,
          input.targetType,
          'cpu',
        ),
        metricsServerDashboard(
          input.clusterId,
          input.namespace || '',
          input.targetName,
          input.targetType,
          'memory',
        ),
      ]);
    } catch (error) {
      state.msStatus = 'error';
      state.msError = (error as Error)?.message || 'unknown error';
      return true;
    }

    const hasCpu = Boolean(
      cpuData &&
      !cpuData.errorCode &&
      Array.isArray(cpuData.series) &&
      cpuData.series.length > 0,
    );
    const hasMem = Boolean(
      memData &&
      !memData.errorCode &&
      Array.isArray(memData.series) &&
      memData.series.length > 0,
    );
    const notFound =
      cpuData?.errorCode === 'MS_NOT_FOUND' ||
      memData?.errorCode === 'MS_NOT_FOUND';

    if (hasCpu || hasMem) {
      if (hasCpu) state.msCpuSamples = cpuData?.series || [];
      if (hasMem) state.msMemSamples = memData?.series || [];
      ring.reset();
      state.msStatus = 'installed';
      state.msFlavor = 'metrics-scraper';
      return true;
    }

    if (notFound) return false;

    const code = cpuData?.errorCode || memData?.errorCode || 'MS_QUERY_ERROR';
    const message =
      cpuData?.message ||
      memData?.message ||
      'metrics-scraper dashboard query failed';
    state.msStatus = 'error';
    state.msError = `${code}: ${message}`;
    return true;
  }

  /** 由原始指标对象构造两条序列（原版 `D`）。 */
  function buildMetricsServerSeries(input: MetricsPanelParams) {
    if (input.targetType === 'node') {
      return {
        cpu: buildNodeCpuSeries(state.msNodeItems, input.targetName) || [],
        mem: buildNodeMemorySeries(state.msNodeItems, input.targetName) || [],
      };
    }
    return {
      cpu:
        buildPodCpuSeries(state.msItems, input.namespace, input.targetName) ||
        [],
      mem:
        buildPodMemorySeries(
          state.msItems,
          input.namespace,
          input.targetName,
        ) || [],
    };
  }

  /** 探测 metrics-server（原版 `R`）。 */
  async function probeMetricsServer(input: MetricsPanelParams) {
    if (await probeDashboard(input)) return;

    let data;
    try {
      if (input.targetType === 'node') {
        data = await metricsServerNodes(input.clusterId);
        if (data && !data.errorCode && data.response?.items) {
          state.msNodeItems = data.response.items;
        }
      } else {
        if (!input.namespace) {
          state.msStatus = 'error';
          state.msError = 'namespace is required for metrics-server pod query';
          return;
        }
        data = await metricsServerPods(
          input.clusterId,
          input.namespace,
          input.targetName,
        );
        state.msItems = normalizePodMetricsResponse(data);
      }
    } catch (error) {
      state.msStatus = 'error';
      state.msError = (error as Error)?.message || 'unknown error';
      return;
    }

    if (!data) {
      state.msStatus = 'unavailable';
      return;
    }
    if (data.errorCode === 'MS_NOT_FOUND') {
      state.msStatus = 'unavailable';
      return;
    }
    if (data.errorCode) {
      state.msStatus = 'error';
      state.msError = `${data.errorCode}: ${data.message || '(no message)'}`;
      return;
    }

    const built = buildMetricsServerSeries(input);
    state.msStatus =
      built.cpu.length > 0 || built.mem.length > 0 ? 'installed' : 'empty';
    state.msFlavor = 'metrics-server';
    ring.append(state.msCpuSamples, built.cpu, 'cpu');
    ring.append(state.msMemSamples, built.mem, 'memory');
  }

  /** 一次完整探测（原版 `M`）。 */
  async function refresh(force = false): Promise<void> {
    if (disposed) return;
    // 既有定时器又已 resolve 的情况下，只有 force 才重探
    if (!force && state.firstLoad === false && shouldContinue()) return;

    state.loading = true;
    try {
      await probePrometheus(params());
      if (state.promStatus === 'installed') {
        state.msStatus = 'skipped';
        state.resolvedSource = 'prometheus';
        // ⚠️ 原版这里就是 `return`：finally 之后那句定时器调度被跳过
        // ⇒ Prometheus 命中时**不再轮询**（15 分钟历史一次取完）。照抄，勿改。
        return;
      }
      await probeMetricsServer(params());
      state.resolvedSource =
        state.msStatus === 'installed' || state.msStatus === 'empty'
          ? 'metrics-server'
          : null;
    } finally {
      state.loading = false;
      state.firstLoad = false;
    }

    // 卸载后（含 await 期间被卸载）不再续排
    if (disposed) return;
    if (shouldContinue()) stopPolling();
    else if (timer === undefined) {
      timer = setInterval(() => {
        void refresh();
      }, POLL_INTERVAL_MS);
    }
  }

  // 四个 prop 变更 ⇒ 重置并立刻重探
  watch(
    () => [
      params().clusterId,
      params().targetName,
      params().namespace,
      params().targetType,
    ],
    () => {
      resetState();
      void refresh();
    },
  );

  const initialReady = refresh();

  onBeforeUnmount(() => {
    disposed = true;
    stopPolling();
  });

  return {
    ...toRefs(state),
    // 原版 expose 的 msCpuSeries / msMemSeries 是样本环的读视图
    msCpuSeries: computed(() => state.msCpuSamples),
    msMemSeries: computed(() => state.msMemSamples),
    initialReady,
    refresh,
  };
}
