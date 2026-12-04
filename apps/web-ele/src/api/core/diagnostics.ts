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
  /** 后端补充的一句话说明（原版 KuboardDiagnosticsFinding.message，NON_NULL 时出现）。 */
  message?: string;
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
 * 后端 `biz/service/diagnostics.go` 认四种 action：
 *   - `cache-evict`（可带 target：menu / authority / all）
 *   - `cluster-sync-restart`（必带 clusterId）
 *   - `cluster-ping`（必带 clusterId）
 *   - `container-transfer-probe`（必带 clusterId / namespace / pod；
 *     可选 container / dir / sizeBytes）—— 实现在
 *     `biz/service/container_transfer_probe.go`，与上游 Java
 *     `ContainerTransferProbeService` 逐行对齐（最多 5 次 exec 续传、
 *     默认 262144 字节、dd / 目录 / 磁盘三类原因码）。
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

/**
 * 反向代理**请求体大小**探测（GET /k8s-ws/request-size，裸路径无域名段）。
 *
 * 后端 `ProxyProbeController.probeRequestSize` 恒返回 `{accepted: true}`，
 * **不回显请求体内容** ⇒ 这个端点的用途是「用越来越大的请求打一下」，
 * 看反向代理在哪一档开始返回 413/400，从而量出 body 上限。
 *
 * 对应原版 bundle `RequestSizePanel-D0Dl24gv.js`。
 */
export function probeRequestSize(params?: {
  /**
   * 填充串：探测「能带多大的请求」时就靠它把 URL/请求体撑大。
   *
   * 后端不看这个参数（probeRequestSize 恒返回 {accepted:true}），
   * 真正判定发生在**反向代理/网关**层（超限时返回 413 或直接断连）。
   */
  pad?: string;
}) {
  return requestClient.get<{ accepted?: boolean }>('/k8s-ws/request-size', {
    // 探测本身就是「带大 body 的 GET」，默认 30s 不够时可以调大
    params,
    timeout: 60_000,
  });
}

/**
 * 上报一次请求体大小探测结果（POST …/diagnostics/request-size-probe）。
 *
 * 上报内容会进诊断快照（`biz/service/diagnostics_request_size.go` 存最近一次），
 * 用来在健康页/诊断快照里给出「当前部署的 body 预算 ≈ 可容纳多少命名空间」。
 *
 * ⚠️ 后端口径：body 缺失或字面量 `null` ⇒ 400「缺少请求体」；
 * 空对象 `{}` 是**非 null 的空对象** ⇒ 200。
 */
export interface RequestSizeProbeReport {
  /** 探测结论：如 'ok' / 'rejected' / 'unknown'。 */
  acceptedBytes?: number;
  /** 是否带上了 Authorization 头（带与不带的上限可能不同）。 */
  authIncluded?: boolean;
  /** 浏览器侧 host（便于区分是不是同一层反代）。 */
  browserHost?: string;
  /** 失败说明。 */
  message?: string;
  /** 探测路径（一般是 /k8s-ws/request-size）。 */
  path?: string;
  /** 被拒绝的首个字节数。 */
  rejectedBytes?: number;
  /** 探测状态。 */
  status?: string;
  /** 上报时间（缺省后端补当前时间）。 */
  timestamp?: string;
}

export function reportRequestSizeProbe(body: RequestSizeProbeReport) {
  return requestClient.post<{ accepted?: boolean }>(
    '/api/health.kubuddy.cn/v4/diagnostics/request-size-probe',
    body,
  );
}
