/**
 * 平台健康诊断的格式化与枚举映射（逐字移植原版 v4.3.7.1 的
 * `diagnostics-CAdRJkuf.js` 与 `zh-B69aLih8.js`）。
 *
 * 来源（本机原版构建产物，可复核）：
 *   kuboard-v4.3.7.1-source/frontend/dist/assets/js/diagnostics-CAdRJkuf.js
 *   kuboard-v4.3.7.1-source/frontend/dist/assets/js/zh-B69aLih8.js
 *   kuboard-v4.3.7.1-source/frontend/dist/assets/js/index-vWrkBSnN.js   （页面主 chunk）
 *
 * 放这里的都是**原版口径**：字节格式化、运行时长、时间格式、状态标签类型、
 * 问题排序，以及请求长度探测的候选档与判定阈值。改这里等于改口径，须与原版对账。
 */

import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

// 原版 index chunk 里是 `Lt.extend(relativeTime)` + `Lt.locale("zh-cn")`，
// 这里照同一路径引插件与语言包；语言包只注册不切换（全局 locale 仍由 app 偏好决定），
// 计算时按实例强制 zh-cn —— 原版无论 UI 语言都硬编码 zh-cn，输出恒为中文。
import 'dayjs/locale/zh-cn';

dayjs.extend(relativeTime);

/** 严重程度排序权重（原版 `i`）：critical → warning → info → ok。 */
export const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  info: 2,
  ok: 3,
  warning: 1,
};

/** 严重程度 → el-tag type（原版 `l`）。 */
export const SEVERITY_TAG: Record<string, string> = {
  critical: 'danger',
  info: 'info',
  ok: 'success',
  warning: 'warning',
};

/** 严重程度 → el-alert type（原版 FindingList 的 `B`）。 */
export const SEVERITY_ALERT: Record<string, string> = {
  critical: 'error',
  info: 'info',
  warning: 'warning',
};

/** healthStatus → el-tag type（原版 `d`）。 */
export const HEALTH_STATUS_TAG: Record<string, string> = {
  error: 'danger',
  ready: 'success',
  unknown: 'info',
};

/** 同步任务状态 → el-tag type（原版 `E`）。 */
export const SYNC_STATUS_TAG: Record<string, string> = {
  created: 'info',
  failed: 'danger',
  processing: 'warning',
  success: 'success',
};

/** 反向代理探测结论 → el-tag type（原版 `G`）。 */
export const PROXY_STATUS_TAG: Record<string, string> = {
  'auth-missing': 'warning',
  'idle-timeout': 'warning',
  ok: 'success',
  unreachable: 'danger',
  unknown: 'info',
  'upgrade-lost': 'danger',
};

/** 请求长度探测结论 → el-tag type（原版 `W`）。 */
export const REQUEST_SIZE_STATUS_TAG: Record<string, string> = {
  failed: 'danger',
  ok: 'success',
  'too-small': 'warning',
  unknown: 'info',
};

/** 健康状态文案（`zh` 的 healthStatus 段）。 */
export const HEALTH_STATUS_TEXT: Record<string, string> = {
  error: '异常',
  ready: '正常',
  unknown: '未知',
};

/** 导入状态文案（`zh` 的 importStatus 段）。 */
export const IMPORT_STATUS_TEXT: Record<string, string> = {
  failed: '导入失败',
  importing: '导入中',
  success: '导入成功',
};

/** 同步任务状态文案（`zh` 的 syncStatus 段）。 */
export const SYNC_STATUS_TEXT: Record<string, string> = {
  created: '待开始',
  failed: '失败',
  processing: '处理中',
  success: '成功',
};

/**
 * 请求长度探测的候选档（原版 `K`：4/8/16/32/64/128 KiB）。
 *
 * 浏览器从最小档往上试，第一档被拒就停；再在最末的「接受档 / 拒绝档」之间二分。
 */
export const REQUEST_SIZE_CANDIDATES = [4, 8, 16, 32, 64, 128].map(
  (k) => k * 1024,
);

/** 「充足」阈值（原版 `v` = 8 KiB）。 */
export const REQUEST_SIZE_OK_THRESHOLD = 8 * 1024;

/** 免鉴权探针路径（原版 `s`）。 */
export const REQUEST_SIZE_PATH = '/k8s-ws/request-size';

/** 请求长度公式的默认口径（原版 `R` / `k` / `w`）。 */
export const REQUEST_SIZE_DEFAULTS = {
  baseQueryBytes: 134,
  bytesPerScope: 31,
  headerOverheadBytes: 1024,
};

/**
 * 严重程度排序权重。
 *
 * 未登记的 severity 按 ok（3）处理 —— 与原版 `i[t] ?? i.ok` 一致。
 */
export function severityRank(severity?: string): number {
  return severity ? (SEVERITY_ORDER[severity] ?? SEVERITY_ORDER.ok ?? 3) : 3;
}

/**
 * 参与展示与计数的问题清单（原版 `v` = 过滤 severity!=='ok' 后按严重程度稳定排序）。
 *
 * 「共 N 项问题」计的是这个数组的长度，不是原始 findings 长度。
 */
export function visibleFindings<T extends { severity?: string }>(
  findings: T[],
): T[] {
  return findings
    .map((finding, index) => ({ finding, index }))
    .filter((item) => item.finding.severity !== 'ok')
    .toSorted((a, b) => {
      const diff =
        severityRank(a.finding.severity) - severityRank(b.finding.severity);
      return diff === 0 ? a.index - b.index : diff;
    })
    .map((item) => item.finding);
}

/**
 * 字节格式化（原版 `F`）：B / KiB / MiB / GiB / TiB，B 不带小数，其余一位小数。
 *
 * 例：1073741824 → `1.0 GiB`；172716 左右 → `168.7 KiB`；512 → `512 B`。
 */
export function formatBytes(bytes?: null | number): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) {
    return '-';
  }
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/**
 * 运行时长（原版 `Y`）：<60s → `Ns`；<1h → `Nm Ns`；<1d → `Nh Nm`；否则 `Nd Nh`。
 */
export function formatUptime(seconds?: null | number): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '-';
  }
  if (seconds < 60) {
    return `${seconds}s`;
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  if (seconds < 86_400) {
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  }
  return `${Math.floor(seconds / 86_400)}d ${Math.floor((seconds % 86_400) / 3600)}h`;
}

/**
 * 绝对时间（原版 `gg()`，页面里导出为 `al`）：`YYYY-MM-DD HH:mm:ssZ`。
 *
 * 原版语义（逐字对齐，不是「随便格式化」）：
 *   · 入参为 `'--'` ⇒ 原样返回 `'--'`；
 *   · 入参为空 ⇒ 返回**空串**（不是 '-'，调用方各自决定怎么显示）；
 *   · 早于 `2000-01-01` ⇒ `'--'`（原版是 `Lt("2000-01-01")`，即**本地时区**的零点，不是 UTC）；
 *   · 无效时间 ⇒ dayjs `format` 的原样输出 `'Invalid Date'`（原版不判 isValid）；
 *   · 其余 ⇒ 按浏览器所在时区输出，带 `+08:00` 这类偏移（dayjs 的 `Z` 记号）。
 */
export function formatDateTime(input?: null | string): string {
  if (input === '--') {
    return '--';
  }
  if (!input) {
    return '';
  }
  // 逐字复刻 gg()：无效入参不判 isValid，交给 format 输出 'Invalid Date'。
  const date = dayjs(input);
  if (date.isBefore(dayjs('2000-01-01'))) {
    return '--';
  }
  return date.format('YYYY-MM-DD HH:mm:ssZ');
}

/** 时间展示的公共取值（原版 `E()` / `$()`：'' 与 '--' 一律显示 '-'）。 */
export function formatTimeOrDash(input?: null | string): string {
  if (!input) {
    return '-';
  }
  const text = formatDateTime(input);
  return text === '' || text === '--' ? '-' : text;
}

/**
 * 相对时间（原版 `Qf()`，KbTime 组件内部 = dayjs `fromNow` + zh-cn）。
 *
 * 不手抄阈值：手算版本在 90s / 22h / 45d 三个档位都会跑偏（实测 dayjs
 * 90s ⇒「2 分钟前」、22h ⇒「1 天前」、46d ⇒「2 个月前」），所以直接调同一个库。
 */
export function formatRelativeTime(input?: null | string): string {
  // 原版 Qf：'--' 原样返回；空值返回**空串**（ClusterTable 在调用处才补 '-'）。
  if (input === '--') {
    return '--';
  }
  if (!input) {
    return '';
  }
  const date = dayjs(input);
  if (date.isBefore(dayjs('2000-01-01'))) {
    return '--';
  }
  return date.locale('zh-cn').fromNow();
}

/** 浏览器侧协议（原版 `j`）：`https:` ⇒ 'https'，其余 ⇒ 'http'。 */
export function browserScheme(protocol: string): string {
  return protocol === 'https:' ? 'https' : 'http';
}

/**
 * X-Forwarded-* 的取值（原版 `p`）：**两种大小写都试**，取第一个非空。
 *
 * 后端回的键可能是 `xForwardedProto`，也可能是 `xforwardedProto`（不同网关/副本）。
 */
export function forwardedHeaders(proxy?: null | Record<string, any>): {
  forwardedFor: string;
  host: string;
  proto: string;
} {
  const pick = (...values: any[]): string => {
    for (const value of values) {
      if (typeof value === 'string' && value.trim() !== '') {
        return value;
      }
    }
    return '';
  };
  const source = proxy ?? {};
  return {
    forwardedFor: pick(source.xforwardedFor, source.xForwardedFor),
    host: pick(source.xforwardedHost, source.xForwardedHost),
    proto: pick(source.xforwardedProto, source.xForwardedProto),
  };
}

/**
 * 缓存资源标签（原版 `U`）：`apiGroup/resource`，core group 只显示 resource。
 */
export function resourceLabel(apiGroup?: string, resource?: string): string {
  if (!resource) {
    return '-';
  }
  return apiGroup ? `${apiGroup}/${resource}` : resource;
}

/** 同步方式文案（原版 `I`）：watch → 监听、polling → 轮询、其余 → 无缓存。 */
export function syncTypeText(syncType?: string): string {
  if (syncType === 'watch') {
    return '监听';
  }
  if (syncType === 'polling') {
    return '轮询';
  }
  return '无缓存';
}

/** 同步方式 → el-tag type（原版 `S`）。 */
export function syncTypeTagType(syncType?: string): string {
  if (syncType === 'watch') {
    return 'success';
  }
  return syncType === 'polling' ? 'warning' : 'info';
}

/**
 * 链路能承载的名称空间数（原版 `q`）。
 *
 * 公式：`floor((accepted - baseQuery - headerOverhead) / bytesPerScope)`，下限 0；
 * accepted 缺失或非有限值 ⇒ undefined（页面显示 `-`）。
 */
export function approxNamespaces(
  acceptedBytes?: null | number,
  formula?: null | {
    baseQueryBytes?: number;
    bytesPerScope?: number;
    headerOverheadBytes?: number;
  },
): number | undefined {
  if (
    acceptedBytes === null ||
    acceptedBytes === undefined ||
    !Number.isFinite(acceptedBytes)
  ) {
    return undefined;
  }
  const baseQueryBytes =
    formula?.baseQueryBytes ?? REQUEST_SIZE_DEFAULTS.baseQueryBytes;
  const headerOverheadBytes =
    formula?.headerOverheadBytes ?? REQUEST_SIZE_DEFAULTS.headerOverheadBytes;
  const bytesPerScope =
    formula?.bytesPerScope ?? REQUEST_SIZE_DEFAULTS.bytesPerScope;
  if (bytesPerScope <= 0) {
    return 0;
  }
  const usable = acceptedBytes - baseQueryBytes - headerOverheadBytes;
  return usable <= 0 ? 0 : Math.floor(usable / bytesPerScope);
}

/** 请求长度探测结论（原版 `z`）：<8KiB ⇒ 偏紧；<=0 或缺失 ⇒ 不足。 */
export function requestSizeStatus(
  acceptedBytes?: null | number,
): 'failed' | 'ok' | 'too-small' {
  if (
    acceptedBytes === null ||
    acceptedBytes === undefined ||
    acceptedBytes <= 0
  ) {
    return 'failed';
  }
  return acceptedBytes >= REQUEST_SIZE_OK_THRESHOLD ? 'ok' : 'too-small';
}

/** 把 pad 拼进探针查询串（原版 `V`）。 */
export function buildPadQuery(bytes: number, path = REQUEST_SIZE_PATH): string {
  const overhead = path.length + 5;
  const padLength = Math.max(0, Math.floor(bytes) - overhead);
  return `${path}?pad=${'x'.repeat(padLength)}`;
}
