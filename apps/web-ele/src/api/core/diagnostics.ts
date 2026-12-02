import { requestClient } from '#/api/request';

/** 平台健康诊断。 */
export interface Diagnostics {
  cacheResources?: any[];
  clusters?: any[];
  findings?: DiagnosticsFinding[];
  license?: Record<string, any>;
  platform?: Record<string, any>;
  proxy?: Record<string, any>;
  proxyProbe?: Record<string, any>;
  timestamp?: string;
  webSocket?: Record<string, any>;
}

export interface DiagnosticsFinding {
  action?: { kind: string; params?: Record<string, any> };
  evidence?: Record<string, any>;
  id: string;
  severity: string;
}

/** 拉取平台健康诊断。 */
export function getDiagnostics() {
  return requestClient.get<Diagnostics>(
    '/api/health.kubuddy.cn/v4/diagnostics',
  );
}

/**
 * 诊断动作（POST /api/health.kubuddy.cn/v4/diagnostics/actions）。
 *
 * 后端 `biz/service/diagnostics.go:1434` 认三种 action：
 *   - `cache-evict`（可带 target：menu / authority / all）
 *   - `cluster-sync-restart`（必带 clusterId）
 *   - `cluster-ping`（必带 clusterId）
 * 未知 action 返回 **200 + success:false**（不是 4xx）。
 */
export interface DiagnosticsActionBody {
  action: string;
  [key: string]: unknown;
}

/** 诊断动作的结果（后端 newOrderedMap 组装，键序 action/success/message/scope?/data?）。 */
export interface DiagnosticsActionResult {
  action?: string;
  data?: Record<string, any>;
  message?: string;
  scope?: string;
  success?: boolean;
}

/** 执行一条诊断动作。 */
export function runDiagnosticsAction(body: DiagnosticsActionBody) {
  return requestClient.post<DiagnosticsActionResult>(
    '/api/health.kubuddy.cn/v4/diagnostics/actions',
    body,
  );
}

/**
 * 反向代理 / WebSocket 探测**上报**（POST …/diagnostics/proxy-probe）。
 *
 * 探测在**浏览器里**做，服务端只存「最近一次」并在 GET /diagnostics 的
 * `proxyProbe` 段与 `proxy-probe-failed` / `proxy-probe-unreachable` 两条 finding 里回显
 * （`biz/service/diagnostics.go:61`、`biz/service/diagnostics.go:1283`）。
 */
export interface ProxyProbeReport {
  authForwarded?: boolean;
  browserScheme?: string;
  message?: string;
  path?: string;
  reachedBackend?: boolean;
  /** 'ok' / 'unreachable' / 'auth-missing' 等（后端按此判 severity）。 */
  status?: string;
  timestamp?: string;
  upgradeForwarded?: boolean;
}

/** 上报一次反向代理探测结果（返回 `{accepted:true}`）。 */
export function reportProxyProbe(body: ProxyProbeReport) {
  return requestClient.post<{ accepted?: boolean }>(
    '/api/health.kubuddy.cn/v4/diagnostics/proxy-probe',
    body,
  );
}
