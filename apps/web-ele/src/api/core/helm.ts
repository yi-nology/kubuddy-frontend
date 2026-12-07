/**
 * Helm 功能面 API 层。
 *
 * 后端真相来源：
 *   · biz/handler/helm/helm_controller.go         （release 侧路由）
 *   · biz/service/helm.go                         （响应结构）
 *   · biz/handler/helm/helm_market_controller.go  （市场侧路由）
 *   · biz/service/helm_market.go                  （响应结构）
 *
 * 路径前缀：/api/helm.kubuddy.cn/v4
 *
 * ⚠️ 信封口径：后端**部分** Helm 端点用非 200 的 code 表达成功（HTTP 仍是 2xx）：
 *   · code=0   ⇒ 同步结果（HelmMarketController 的写接口、values-schema）
 *   · code=202 ⇒ 异步操作已提交（install / upgrade / rollback / uninstall）
 *   requestClient 只认 code=200，其余一律抛 KubuddyApiError ⇒ 这里在 API 层
 *   把这两类 code 还原成正常返回值（KubuddyApiError.data 即原始 data 段）。
 */
import { KubuddyApiError, requestClient } from '#/api/request';

/** Helm API 前缀。 */
const HELM_BASE = '/api/helm.kubuddy.cn/v4';

/** 视为「成功」的非 200 信封 code（HTTP 状态仍是 2xx）。 */
const LOOSE_OK_CODES = new Set([0, 202]);

/** 把 code=0 / code=202 的成功信封还原成正常返回值。 */
async function loose<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof KubuddyApiError && LOOSE_OK_CODES.has(error.code)) {
      return error.data as T;
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 响应模型
// ---------------------------------------------------------------------------

/** Release 摘要（后端 helmReleaseSummaryOut）。 */
export interface HelmReleaseSummary {
  appVersion: string;
  chart: string;
  chartName: string;
  chartVersion?: string;
  name: string;
  namespace: string;
  revision: number;
  status: string;
  updated: string;
}

/** Release 详情（后端 helmReleaseDetailOut；读取失败时只有 revision=0）。 */
export interface HelmReleaseDetail {
  appVersion?: string;
  chart?: string;
  chartName?: string;
  chartVersion?: string;
  description?: string;
  name?: string;
  namespace?: string;
  revision: number;
  status?: string;
  updated?: string;
}

/** 历史版本（后端 helmReleaseRevisionOut）。 */
export interface HelmReleaseRevision {
  chart: string;
  description: string;
  revision: number;
  status: string;
  updated: string;
}

/** Release 关联资源的状态（后端 helmResourceStatusOut）。 */
export interface HelmResourceStatus {
  kind: string;
  message?: string;
  name: string;
  readyReplicas: number;
  reason?: string;
  replicas: number;
  status: string;
}

/** Release 托管的资源清单（后端 helmManagedResourceOut）。 */
export interface HelmManagedResource {
  apiGroupVersion: string;
  creationTimestamp?: string;
  kind: string;
  message?: string;
  missing: boolean;
  name: string;
  namespace: string;
  readyReplicas: number;
  replicas: number;
  resource: string;
  status: string;
}

/** 异步操作已提交的响应（后端 helmSubmitResponse）。 */
export interface HelmSubmitResponse {
  eventStreamUrl?: string;
  sessionId?: string;
}

/** 操作事件（SSE 推送，后端 helmEvent）。 */
export interface HelmEvent {
  action?: string;
  completed?: boolean;
  elapsedSeconds?: number;
  exitCode?: number;
  logLine?: string;
  namespace?: string;
  releaseName?: string;
  resources?: HelmResourceStatus[];
  sessionId?: string;
  terminated?: boolean;
  timeoutSeconds?: number;
  type?: string;
}

/** Chart 仓库（后端 helmChartRepoOut）。 */
export interface HelmChartRepo {
  chartCount?: number;
  createTime?: string;
  id: string;
  insecureSkipTlsVerify?: boolean;
  lastError?: string;
  lastUpdateTime?: string;
  name: string;
  passCredentialsAll?: boolean;
  password?: string;
  resourceVersion?: number;
  status: string;
  url: string;
  username?: string;
}

/** Chart 摘要（后端 helmChartSummaryOut）。 */
export interface HelmChartSummary {
  appVersion?: string;
  chart?: string;
  description?: string;
  home?: string;
  keywords?: string[];
  name?: string;
  repository?: string;
  version?: string;
}

/** Chart 可用版本（后端 helmChartVersionOut）。 */
export interface HelmChartVersion {
  appVersion?: string;
  description?: string;
  kubeVersion?: string;
  version?: string;
}

/** Chart 维护者（后端 helmChartMaintainerOut）。 */
export interface HelmChartMaintainer {
  email?: string;
  name?: string;
  url?: string;
}

/** Chart 依赖（后端 helmChartDependencyOut）。 */
export interface HelmChartDependency {
  alias?: string;
  condition?: string;
  enabled?: boolean;
  name?: string;
  repository?: string;
  tags?: string[];
  version?: string;
}

/** Chart 元信息（后端 helmChartInfoOut）。 */
export interface HelmChartInfo {
  annotations?: Record<string, string>;
  apiVersion?: string;
  appVersion?: string;
  dependencies?: HelmChartDependency[];
  deprecated?: boolean;
  description?: string;
  home?: string;
  icon?: string;
  keywords?: string[];
  kubeVersion?: string;
  maintainers?: HelmChartMaintainer[];
  name?: string;
  sources?: string[];
  type?: string;
  version?: string;
}

// ---------------------------------------------------------------------------
// 请求模型
// ---------------------------------------------------------------------------

/** 安装 / 升级的请求体。 */
export interface HelmReleaseActionPayload {
  chart: string;
  chartUploadId?: string;
  createNamespace?: boolean;
  dryRun?: boolean;
  /** Release 名称（安装时必填；升级时由路径参数决定）。 */
  name?: string;
  namespace?: string;
  timeout?: number;
  values?: string;
  version?: string;
  wait?: boolean;
}

/** 回滚请求体。 */
export interface HelmRollbackPayload {
  revision: number;
  timeout?: number;
  wait?: boolean;
}

/** Chart 仓库创建请求体。 */
export interface HelmChartRepoCreatePayload {
  insecureSkipTlsVerify?: boolean;
  name: string;
  passCredentialsAll?: boolean;
  password?: string;
  url: string;
  username?: string;
}

/** Chart 仓库更新请求体（后端不接收 name，仓库名不可改）。 */
export interface HelmChartRepoUpdatePayload {
  insecureSkipTlsVerify?: boolean;
  passCredentialsAll?: boolean;
  password?: string;
  url?: string;
  username?: string;
}

// ---------------------------------------------------------------------------
// Release 接口
// ---------------------------------------------------------------------------

/** 列出命名空间下的 release。 */
export function listReleases(clusterId: string, namespace: string) {
  return requestClient.get<HelmReleaseSummary[]>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases`,
  );
}

/** Release 详情。 */
export function getRelease(clusterId: string, namespace: string, name: string) {
  return requestClient.get<HelmReleaseDetail>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}`,
  );
}

/** Release 关联资源（Pod / Deployment）的状态。 */
export function getReleaseResources(
  clusterId: string,
  namespace: string,
  name: string,
) {
  return requestClient.get<HelmResourceStatus[]>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/resources`,
  );
}

/** Release 托管的资源清单。 */
export function getManagedResources(
  clusterId: string,
  namespace: string,
  name: string,
) {
  return requestClient.get<HelmManagedResource[]>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/managed-resources`,
  );
}

/** Release 的历史版本。 */
export function listRevisions(
  clusterId: string,
  namespace: string,
  name: string,
) {
  return requestClient.get<HelmReleaseRevision[]>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/revisions`,
  );
}

/** 某个版本的 manifest（YAML 文本）。 */
export function getReleaseManifest(
  clusterId: string,
  namespace: string,
  name: string,
  revision: number,
) {
  return requestClient.get<string>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/revisions/${revision}/manifest`,
  );
}

/** 某个版本的 notes（YAML 文本）。 */
export function getReleaseNotes(
  clusterId: string,
  namespace: string,
  name: string,
  revision: number,
) {
  return requestClient.get<string>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/revisions/${revision}/notes`,
  );
}

/** 某个版本的 values（YAML 文本）。 */
export function getReleaseValues(
  clusterId: string,
  namespace: string,
  name: string,
  revision: number,
) {
  return requestClient.get<string>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/revisions/${revision}/values`,
  );
}

/** 安装 release（异步提交）。 */
export function installRelease(
  clusterId: string,
  namespace: string,
  payload: HelmReleaseActionPayload,
) {
  return loose(() =>
    requestClient.post<HelmSubmitResponse>(
      `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases`,
      payload,
    ),
  );
}

/** 升级 release（异步提交）。 */
export function upgradeRelease(
  clusterId: string,
  namespace: string,
  name: string,
  payload: HelmReleaseActionPayload,
) {
  return loose(() =>
    requestClient.put<HelmSubmitResponse>(
      `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}`,
      payload,
    ),
  );
}

/** 回滚 release（异步提交）。 */
export function rollbackRelease(
  clusterId: string,
  namespace: string,
  name: string,
  payload: HelmRollbackPayload,
) {
  return loose(() =>
    requestClient.post<HelmSubmitResponse>(
      `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/rollback`,
      payload,
    ),
  );
}

/** 卸载 release（异步提交）。 */
export function uninstallRelease(
  clusterId: string,
  namespace: string,
  name: string,
) {
  return loose(() =>
    requestClient.delete<HelmSubmitResponse>(
      `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}`,
    ),
  );
}

// ---------------------------------------------------------------------------
// 市场接口
// ---------------------------------------------------------------------------

/** Chart 仓库列表。 */
export function listChartRepos() {
  return requestClient.get<HelmChartRepo[]>(`${HELM_BASE}/chart-repos`);
}

/** 新增 Chart 仓库。 */
export function createChartRepo(payload: HelmChartRepoCreatePayload) {
  return loose(() =>
    requestClient.post<HelmChartRepo>(`${HELM_BASE}/chart-repos`, payload),
  );
}

/** 更新 Chart 仓库（仓库名不可改）。 */
export function updateChartRepo(
  id: string,
  payload: HelmChartRepoUpdatePayload,
) {
  return loose(() =>
    requestClient.put<HelmChartRepo>(
      `${HELM_BASE}/chart-repos/${encodeURIComponent(id)}`,
      payload,
    ),
  );
}

/** 删除 Chart 仓库。 */
export function deleteChartRepo(id: string) {
  return loose(() =>
    requestClient.delete<Record<string, unknown>>(
      `${HELM_BASE}/chart-repos/${encodeURIComponent(id)}`,
    ),
  );
}

/** 刷新 Chart 仓库索引（后端为 PUT /chart-repos/{id}/refresh）。 */
export function refreshChartRepo(id: string) {
  return loose(() =>
    requestClient.put<HelmChartRepo>(
      `${HELM_BASE}/chart-repos/${encodeURIComponent(id)}/refresh`,
      {},
    ),
  );
}

/** 市场 Chart 列表（keyword / repoName 由后端过滤）。 */
export function listCharts(params?: { keyword?: string; repoName?: string }) {
  return requestClient.get<HelmChartSummary[]>(`${HELM_BASE}/charts`, {
    params,
  });
}

/**
 * Chart 元信息。
 *
 * ⚠️ 必须包 `loose()`：后端这个端点的成功信封是 **`code:0`**（不是 200），
 * 而客户端信封只认 200 ⇒ 不包会被当成失败抛出，`Promise.all` 里连带
 * README / values 一起作废，Chart 详情抽屉表现为「字段全空 + 暂无 README」。
 * （2026-12-07 在 43 环境实测复现：四个接口都 200，控制台报
 *  `请求失败 GET .../chart-info` 与 `加载 Chart 详情失败`。）
 */
export function getChartInfo(repo: string, name: string, version?: string) {
  return loose(() =>
    requestClient.get<HelmChartInfo>(
      `${HELM_BASE}/charts/${encodeURIComponent(repo)}/${encodeURIComponent(name)}/chart-info`,
      { params: version ? { version } : undefined },
    ),
  );
}

/** Chart README（Markdown 文本）。同样包 loose()：与 chart-info 保持同一容错口径。 */
export function getChartReadme(repo: string, name: string, version?: string) {
  return loose(() =>
    requestClient.get<string>(
      `${HELM_BASE}/charts/${encodeURIComponent(repo)}/${encodeURIComponent(name)}/readme`,
      { params: version ? { version } : undefined },
    ),
  );
}

/** Chart 默认 values（YAML 文本）。同样包 loose()。 */
export function getChartValues(repo: string, name: string, version?: string) {
  return loose(() =>
    requestClient.get<string>(
      `${HELM_BASE}/charts/${encodeURIComponent(repo)}/${encodeURIComponent(name)}/values`,
      { params: version ? { version } : undefined },
    ),
  );
}

/** Chart 可用版本列表。同样包 loose()。 */
export function listChartVersions(repo: string, name: string) {
  return loose(() =>
    requestClient.get<HelmChartVersion[]>(
      `${HELM_BASE}/charts/${encodeURIComponent(repo)}/${encodeURIComponent(name)}/versions`,
    ),
  );
}

/** 上传 Chart 包的结果（后端 helmChartUploadResultOut）。 */
export interface HelmChartUploadResult {
  appVersion?: string;
  /** 服务端临时目录里的 Chart 名（从 Chart.yaml 读出来的）。 */
  chartName: string;
  /** 后续安装/升级请求里用 chartUploadId 代替 chart。 */
  chartUploadId: string;
  chartVersion: string;
  description?: string;
  /** 服务端临时文件路径（原版会回显，前端不展示）。 */
  tempPath?: string;
}

/**
 * 上传 .tgz / .tar.gz Chart 包（「上传 .tgz 包」来源用）。
 *
 * 后端 POST .../releases/chart-upload：只收 multipart/form-data，part 名必须是
 * `file`，上限 50MB，非 gzip 或非 .tgz/.tar.gz 直接 400。
 */
export function uploadChart(clusterId: string, namespace: string, file: File) {
  return requestClient.upload<HelmChartUploadResult>(
    `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/chart-upload`,
    { file },
  );
}

/**
 * Chart 的 values.schema.json（JSON Schema 文本）。
 *
 * 后端在 chart 没有提供 schema 时返回 code=0 且 data 缺省 ⇒ 这里返回 undefined。
 */
export function getValuesSchema(
  clusterId: string,
  namespace: string,
  repo: string,
  name: string,
  version?: string,
) {
  return loose(() =>
    requestClient.get<string | undefined>(
      `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/charts/${encodeURIComponent(repo)}/${encodeURIComponent(name)}/values-schema`,
      { params: version ? { version } : undefined },
    ),
  );
}

// ---------------------------------------------------------------------------
// 操作事件流（SSE）
// ---------------------------------------------------------------------------

/** 事件流订阅回调。 */
export interface HelmEventStreamOptions {
  onEnd?: () => void;
  onError?: (error: unknown) => void;
  onEvent?: (event: HelmEvent, eventType: string) => void;
}

/**
 * 订阅 release 的操作事件流。
 *
 * 后端该端点只吐 text/event-stream ⇒ 走 requestClient.requestSSE（它会补
 * Authorization 头），返回体按 SSE 帧自行解析。
 *
 * @returns 取消订阅的函数。
 */
export function streamReleaseEvents(
  clusterId: string,
  namespace: string,
  name: string,
  sessionId: string,
  options: HelmEventStreamOptions = {},
): () => void {
  const controller = new AbortController();
  const url = `${HELM_BASE}/${encodeURIComponent(clusterId)}/namespaces/${encodeURIComponent(namespace)}/releases/${encodeURIComponent(name)}/events?sessionId=${encodeURIComponent(sessionId)}`;
  const parse = createHelmEventParser((event, eventType) => {
    options.onEvent?.(event, eventType);
  });

  requestClient
    .requestSSE(url, undefined, {
      onMessage: (chunk) => parse(chunk),
      signal: controller.signal,
    })
    .then(() => options.onEnd?.())
    .catch((error: unknown) => {
      if (controller.signal.aborted) return;
      options.onError?.(error);
    });

  return () => controller.abort();
}

/**
 * SSE 帧解析器。
 *
 * hertz 的 sse.Writer 输出 `event: <type>\ndata: <data>\n\n`，心跳是 `:heartbeat\n`
 * （注释行，需忽略）；data 可能被拆成多行 `data: `。
 */
export function createHelmEventParser(
  onEvent: (event: HelmEvent, eventType: string) => void,
): (chunk: string) => void {
  let buffer = '';
  return (chunk: string) => {
    buffer += chunk.replaceAll('\r\n', '\n');
    let index = buffer.indexOf('\n\n');
    while (index !== -1) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      parseHelmEventFrame(frame, onEvent);
      index = buffer.indexOf('\n\n');
    }
  };
}

/** 解析单个 SSE 帧。 */
function parseHelmEventFrame(
  frame: string,
  onEvent: (event: HelmEvent, eventType: string) => void,
) {
  let eventType = 'message';
  const dataLines: string[] = [];
  for (const rawLine of frame.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    // 空行与注释行（心跳）忽略
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') eventType = value || 'message';
    else if (field === 'data') dataLines.push(value);
  }
  if (dataLines.length === 0) return;
  const payload = dataLines.join('\n');
  let event: HelmEvent;
  try {
    event = JSON.parse(payload) as HelmEvent;
  } catch {
    // 非 JSON 负载（例如 "connected" 提示）按日志行展示
    event = { logLine: payload };
  }
  onEvent(event, eventType);
}

// ---------------------------------------------------------------------------
// values.schema.json 辅助（安装 / 升级页渲染表单用）
// ---------------------------------------------------------------------------

/** JSON Schema 节点（只覆盖 Helm values.schema.json 用到的字段）。 */
export interface HelmSchemaNode {
  default?: unknown;
  description?: string;
  enum?: unknown[];
  properties?: Record<string, HelmSchemaNode>;
  required?: string[];
  title?: string;
  type?: string;
}

/** 展平后的一个可编辑字段。 */
export interface HelmValuesSchemaField {
  default?: unknown;
  description?: string;
  enum?: unknown[];
  path: string;
  required?: boolean;
  title: string;
  type?: string;
}

/**
 * 把 JSON Schema 展平成「点分路径 + 字段」列表。
 *
 * 对象类型会同时产出一个分组条目（type=object）与它的子字段。
 */
export function flattenValuesSchema(
  schema?: HelmSchemaNode | null,
): HelmValuesSchemaField[] {
  const out: HelmValuesSchemaField[] = [];
  const walk = (node: HelmSchemaNode, prefix: string) => {
    const properties = node.properties ?? {};
    const requiredNames = new Set(node.required);
    for (const [name, child] of Object.entries(properties)) {
      const path = prefix ? `${prefix}.${name}` : name;
      const required = requiredNames.has(name);
      const children = child.properties ?? {};
      if (Object.keys(children).length > 0) {
        out.push({
          description: child.description,
          path,
          required,
          title: child.title ?? name,
          type: 'object',
        });
        walk(child, path);
        continue;
      }
      out.push({
        default: child.default,
        description: child.description,
        enum: child.enum,
        path,
        required,
        title: child.title ?? name,
        type: child.type,
      });
    }
  };
  if (schema) walk(schema, '');
  return out;
}

/** 按展平字段生成一份初始值（schema 的 default 优先）。 */
export function schemaDefaultValues(
  fields: HelmValuesSchemaField[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.default !== undefined) {
      out[field.path] = field.default;
    } else if (field.type === 'boolean') {
      out[field.path] = false;
    } else if (field.type === 'integer' || field.type === 'number') {
      out[field.path] = 0;
    } else {
      out[field.path] = '';
    }
  }
  return out;
}

/** 把「点分路径 → 值」的扁平表还原成嵌套对象。 */
export function unflattenValues(
  flat: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(flat)) {
    const parts = path.split('.');
    let cursor = out;
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts[i] ?? '';
      const current = cursor[key];
      if (!current || typeof current !== 'object' || Array.isArray(current)) {
        cursor[key] = {};
      }
      cursor = cursor[key] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1] ?? '';
    if (last) cursor[last] = value;
  }
  return out;
}

/**
 * 把对象序列化成 YAML（安装 / 升级提交用的 values 文本）。
 *
 * 只覆盖 Helm values 的常见形态：嵌套映射、标量、标量数组。
 */
export function toYaml(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value.map((item) => `${pad}- ${toYamlScalar(item)}`).join('\n');
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, item]) => item !== undefined,
    );
    if (entries.length === 0) return '{}';
    return entries
      .map(([key, item]) => {
        const isContainer =
          item !== null &&
          typeof item === 'object' &&
          (Array.isArray(item)
            ? item.length > 0
            : Object.keys(item as object).length > 0);
        if (isContainer) {
          return `${pad}${key}:\n${toYaml(item, indent + 1)}`;
        }
        return `${pad}${key}: ${toYamlScalar(item)}`;
      })
      .join('\n');
  }
  return `${pad}${toYamlScalar(value)}`;
}

/** 标量的 YAML 写法。 */
function toYamlScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') {
    return String(value);
  }
  const text = String(value);
  if (text === '') return "''";
  if (/^[A-Za-z_][\w.-]*$/.test(text) || /^\d+(\.\d+)?$/.test(text)) {
    return text;
  }
  // 其它字符串用双引号（JSON 字符串是合法的 YAML 双引号标量）
  return JSON.stringify(text);
}
