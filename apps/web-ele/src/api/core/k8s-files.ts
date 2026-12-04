import { requestClient } from '#/api/request';

/**
 * Pod 容器内文件下载 / 上传（对应上游 `K8sFileDownloadController` 与
 * `K8sFileUploadController`）。
 *
 * 上游真相源（反编译取证，见后端 `biz/service/k8s_file_transfer.go` 顶部注释）：
 *   - 下载：`exec ["ls","-ldQ","--color=never",path]` 做 stat，
 *     stdout 为空 ⇒ 404；首 token 以 `d` 开头 ⇒ 400「暂不支持下载目录」；
 *     然后 `exec ["dd","if=<path>","status=noxfer"]` 流式回写浏览器；
 *   - 上传：探针 `exec ["dd","if=/dev/null","of=/dev/null","count=0","status=none"]`
 *     （判断容器里有没有 `dd`）；写入 `exec ["dd","of=<tmp>","status=none","bs=1024"]`，
 *     写满再 `mv -f` 改名 ⇒ 避免半截文件覆盖原文件；
 *   - 两个 HEAD（`probe`）都是**空动作**：200 + `X-Kuboard-Streaming: 1` +
 *     `Content-Length: 0`，只用于预检「反向代理/鉴权链是否放行这条路径」。
 *
 * ⚠️ 关键实现约束：
 *   - 鉴权走 **Authorization: Bearer**（不是 Cookie）⇒ 不能用 `<a download>` 或
 *     `window.open` 直接下载，必须走 requestClient 拿 Blob 再落盘；
 *   - 上传请求体是**裸字节流**（后端读 `c.Request.BodyStream()`），
 *     不是 multipart ⇒ 不能用 `requestClient.upload`（那个会包 FormData）；
 *   - `offset` 单位是**字节**且必须是 1024 的整数倍（后端 `seek=offset/1024`）；
 *   - 上传/下载都可能超过 30s 默认超时 ⇒ 显式放开 timeout。
 */

/** 文件传输端点前缀（下载 / 上传两套，路径结构相同）。 */
function transferUrl(
  kind: 'k8s-download' | 'k8s-upload',
  clusterId: string,
  namespace: string,
  pod: string,
): string {
  return `/${kind}/${encodeURIComponent(clusterId)}/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(pod)}/files`;
}

/** 从 Content-Disposition 里取文件名（后端用 RFC 5987 的 filename*= 形态）。 */
export function filenameFromDisposition(
  disposition: string | undefined,
  fallback: string,
): string {
  if (!disposition) {
    return fallback;
  }
  // filename*=UTF-8''<percent-encoded>
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replaceAll(/^"|"$/g, ''));
    } catch {
      // 解码失败就退回普通 filename
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain?.[1]?.trim() || fallback;
}

/** 预览下载目标（HEAD 探测，不产生任何动作）。 */
export function probePodFileDownload(params: {
  clusterId: string;
  namespace: string;
  pod: string;
}) {
  return requestClient.request<unknown>(
    transferUrl('k8s-download', params.clusterId, params.namespace, params.pod),
    { method: 'HEAD', timeout: 30_000 },
  );
}

/**
 * 下载容器内文件，返回 Blob 与文件名。
 *
 * 目录、不存在、不可读都由后端在 stat 阶段拦掉（400 / 404），
 * 这里只把 HTTP 错误原样抛给调用方展示。
 */
export async function downloadPodFile(params: {
  clusterId: string;
  container?: string;
  namespace: string;
  path: string;
  pod: string;
}): Promise<{ blob: Blob; filename: string }> {
  const res: any = await requestClient.download(
    transferUrl('k8s-download', params.clusterId, params.namespace, params.pod),
    {
      params: {
        path: params.path,
        ...(params.container ? { container: params.container } : {}),
      },
      responseReturn: 'raw',
      timeout: 0,
    },
  );
  const blob: Blob =
    res?.data instanceof Blob ? res.data : new Blob([res?.data]);
  const fallback = params.path.split('/').findLast(Boolean) ?? 'download';
  return {
    blob,
    filename: filenameFromDisposition(
      res?.headers?.['content-disposition'],
      fallback,
    ),
  };
}

/** 触发浏览器落盘（Blob 已经拿到手，这里只负责造链）。 */
export function saveBlobAs(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  // 立刻 revoke 会让部分浏览器取消下载 ⇒ 延后释放
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** 预览上传目标（HEAD 探测：容器里有没有 dd、链路是否放行）。 */
export function probePodFileUpload(params: {
  clusterId: string;
  namespace: string;
  pod: string;
}) {
  return requestClient.request<unknown>(
    transferUrl('k8s-upload', params.clusterId, params.namespace, params.pod),
    { method: 'HEAD', timeout: 30_000 },
  );
}

/** 上传结果（后端 `fileUpload` 返回的 Map）。 */
export interface PodFileUploadResult {
  /** 容器内最终路径。 */
  path?: string;
  /** 本次写入的字节数（后端 fileUpload 返回的字段名就是 bytes）。 */
  bytes?: number;
  /** 续传起点（首次上传为 0）。 */
  resumedFrom?: number;
  [k: string]: unknown;
}

/**
 * 上传一个文件到容器内（单次全量）。
 *
 * @param params.offset     续传起点（字节，1024 的整数倍）；首次传 0/省略
 * @param params.resumePath 续传时上一次的隐藏临时文件路径（后端校验同目录同目标）
 */
export async function uploadPodFile(params: {
  clusterId: string;
  container?: string;
  file: Blob | File;
  namespace: string;
  offset?: number;
  path: string;
  pod: string;
  resumePath?: string;
}): Promise<PodFileUploadResult> {
  return requestClient.post<PodFileUploadResult>(
    transferUrl('k8s-upload', params.clusterId, params.namespace, params.pod),
    params.file,
    {
      headers: { 'Content-Type': 'application/octet-stream' },
      params: {
        path: params.path,
        ...(params.container ? { container: params.container } : {}),
        ...(params.offset ? { offset: params.offset } : {}),
        ...(params.resumePath ? { resumePath: params.resumePath } : {}),
      },
      // 大文件不设上限；0 在 axios 里表示不超时
      timeout: 0,
    },
  );
}
