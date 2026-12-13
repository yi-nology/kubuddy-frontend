import { requestClient } from '#/api/request';

/**
 * 集群缓存导出 CSV（对齐上游 v4.3.7.1 ClusterCacheExportController）。
 *
 * ⚠️ 这条接口**不是 KuBuddy 响应信封**：响应体是 CSV 文件流
 *    （Content-Type: text/csv;charset=UTF-8），提示信息在响应头里
 *    （X-Kuboard-Exported-Rows / X-Kuboard-Truncated / X-Kuboard-Skipped-Scopes）。
 *    ⇒ 必须走 responseReturn:'raw' + responseType:'blob'，
 *      否则统一响应拦截器会把这坨 CSV 当 JSON 信封拆（拆不出来 ⇒ 页面拿到 undefined）。
 */

/** 导出列（对应 KuboardExportRequest.Column）。 */
export interface ExportColumn {
  /** 表头文案（按界面语言下发，服务端原样写进 CSV 首行）。 */
  header?: string;
  /** 列键（必须命中服务端白名单：nodes 22 列 / pods 10 列 / deployments 9 列）。 */
  key: string;
}

/** 导出筛选条件（对应 KuboardExportRequest.Filters，与列表请求同名同义）。 */
export interface ExportFilters {
  createTimeEnd?: string;
  createTimeStart?: string;
  labelSelector?: string;
  name?: string;
  nodeStatus?: string;
  orderBy?: string;
  taintSelector?: string;
}

/** 导出请求体（对应 KuboardExportRequest）。 */
export interface ExportRequest {
  /** API 组（core 组为空串）。 */
  apiGroup: string;
  /** 单集群等值过滤。 */
  clusterId?: string;
  /** 导出列。 */
  columns: ExportColumn[];
  /** 筛选条件。 */
  filters?: ExportFilters;
  /** 行数上限（服务端夹到 [1, 10000]）。 */
  limit?: number;
  /** 是否命名空间级资源。 */
  namespaced: boolean;
  /** 复数资源名（首版仅支持 nodes / pods / apps-deployments）。 */
  resource: string;
  /** 集群/名称空间 scope（空 = 授权范围内全部）。 */
  scopes?: string[];
  /** 页码（导出范围「当前页 N 行」；缺省 = 不分页）。 */
  pageNum?: number;
  /** 每页行数（导出范围「当前页 N 行」；缺省 = 不分页）。 */
  pageSize?: number;
  /** 指定导出的缓存行 id（导出范围「已选 N 项」；空 = 不按 id 过滤）。 */
  rowIds?: string[];
}

/** 导出结果：CSV 二进制 + 响应头提示。 */
export interface ExportCsvResult {
  /** CSV 文件内容。 */
  blob: Blob;
  /** 实际导出行数（X-Kuboard-Exported-Rows）。 */
  exportedRows: number;
  /** 服务端下发的文件名（Content-Disposition）。 */
  fileName: string;
  /** 因无权限被跳过的 scope 数（X-Kuboard-Skipped-Scopes）。 */
  skippedScopes: number;
  /** 被跳过 scope 的明细（X-Kuboard-Skipped-Scopes-Detail，可空）。 */
  skippedScopesDetail: string;
  /** 是否因超限被截断（X-Kuboard-Truncated）。 */
  truncated: boolean;
}

/** 原始响应（只取用到的字段，避免在应用层依赖 axios 类型）。 */
interface RawCsvResponse {
  data: Blob;
  headers?: Record<string, string | undefined>;
  status: number;
}

/** 大小写不敏感地取响应头（不同网关对 header 名的大小写处理不一致）。 */
function headerOf(
  headers: Record<string, string | undefined> | undefined,
  name: string,
): string {
  if (!headers) return '';
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value ?? '';
  }
  return '';
}

/** 解析 Content-Disposition 里的文件名（上游用 filename*=UTF-8'' 形式）。 */
function fileNameOf(disposition: string, fallback: string): string {
  if (!disposition) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8?.[1]) return decodeURIComponent(utf8[1]);
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  if (plain?.[1]) return decodeURIComponent(plain[1]);
  return fallback;
}

/**
 * 错误体是 JSON 信封，但 responseType=blob 会把它裹成 Blob
 * ⇒ 这里把 Blob 读回文本再取 message，避免只看到「HTTP 400」。
 */
async function errorMessageOf(
  data: unknown,
  fallback: string,
): Promise<string> {
  try {
    if (data instanceof Blob) {
      const text = await data.text();
      const parsed = JSON.parse(text) as { message?: string };
      if (parsed?.message) return parsed.message;
      if (text) return text.slice(0, 200);
    }
    if (typeof data === 'string' && data) return data.slice(0, 200);
  } catch {
    /* 解析失败就用兜底文案 */
  }
  return fallback;
}

/** 导出 CSV（POST .../cluster-cache/export）。 */
export async function exportClusterCacheCsv(
  body: ExportRequest,
): Promise<ExportCsvResult> {
  let response: RawCsvResponse;
  try {
    response = (await requestClient.post(
      '/api/cluster.kuboard.cn/v4/cluster-cache/export',
      body,
      { responseReturn: 'raw', responseType: 'blob' },
    )) as unknown as RawCsvResponse;
  } catch (error: any) {
    // 非 2xx ⇒ requestClient 归一成 KubuddyHttpError（data = 响应体，Blob 也在里面）。
    throw new Error(
      await errorMessageOf(
        error?.data ?? error?.response?.data,
        error?.message ?? '导出失败',
      ),
      { cause: error },
    );
  }

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      await errorMessageOf(
        response.data,
        `导出失败（HTTP ${response.status}）`,
      ),
    );
  }

  const headers = response.headers ?? {};
  const exportedRows = Number(headerOf(headers, 'X-Kuboard-Exported-Rows'));
  const truncated = headerOf(headers, 'X-Kuboard-Truncated') === 'true';
  const skippedScopes = Number(headerOf(headers, 'X-Kuboard-Skipped-Scopes'));

  return {
    blob: response.data,
    exportedRows: Number.isFinite(exportedRows) ? exportedRows : 0,
    fileName: fileNameOf(
      headerOf(headers, 'Content-Disposition'),
      `${body.resource}-export.csv`,
    ),
    skippedScopes: Number.isFinite(skippedScopes) ? skippedScopes : 0,
    skippedScopesDetail: headerOf(headers, 'X-Kuboard-Skipped-Scopes-Detail'),
    truncated,
  };
}

/** 把导出结果交给浏览器下载（Blob + a[download]）。 */
export function downloadCsv(result: ExportCsvResult): void {
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
