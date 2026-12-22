import { requestClient } from '#/api/request';

/**
 * 通过 /k8s-api 代理访问集群资源。
 *
 * 后端把请求原样转发到目标集群的 apiserver，
 * 返回的就是 Kubernetes 原生 JSON（List / 对象）。
 */
export function k8sList(
  clusterId: string,
  apiGroup: string,
  resource: string,
  namespace?: string,
) {
  const base = apiGroup ? `/apis/${apiGroup}/v1` : '/api/v1';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return requestClient.get<any>(
    `/k8s-api/${clusterId}${base}${ns}/${resource}`,
  );
}

/** 列出命名空间。 */
export function k8sNamespaces(clusterId: string) {
  return requestClient.get<any>(`/k8s-api/${clusterId}/api/v1/namespaces`);
}

/** 列出节点。 */
export function k8sNodes(clusterId: string) {
  return requestClient.get<any>(`/k8s-api/${clusterId}/api/v1/nodes`);
}

/**
 * 更新（PUT）一个 K8s 对象（走 /k8s-api 代理原样转发给 apiserver）。
 * 「调整镜像版本」页需要把改过的 workload PUT 回去（对齐原版 K8sMethodEnum.put）。
 */
export function k8sUpdate(
  clusterId: string,
  apiGroup: string,
  resource: string,
  namespace: string,
  name: string,
  body: any,
) {
  const base = apiGroup ? `/apis/${apiGroup}/v1` : '/api/v1';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return requestClient.put<any>(
    `/k8s-api/${clusterId}${base}${ns}/${resource}/${encodeURIComponent(name)}`,
    body,
  );
}

/**
 * 通用路径版访问器（导入 / 导出 K8S 对象要按任意 apiserver 路径取放）。
 * path 形如 /api/v1/namespaces/default/pods。
 */
export function k8sGetPath(clusterId: string, path: string) {
  return requestClient.get<any>(`/k8s-api/${clusterId}${path}`);
}

/** POST 一个对象（创建）。 */
export function k8sPostPath(clusterId: string, path: string, body: any) {
  return requestClient.post<any>(`/k8s-api/${clusterId}${path}`, body);
}

/** PUT 一个对象（覆盖更新）。 */
export function k8sPutPath(clusterId: string, path: string, body: any) {
  return requestClient.put<any>(`/k8s-api/${clusterId}${path}`, body);
}

/**
 * PATCH 一个对象（局部更新 / 子树更新）。
 *
 * 用途：详情页头部的**副本数步进器**走的是 scale 子资源
 *   `PATCH /apis/apps/v1/namespaces/<ns>/<kind>/<name>/scale`，body `{ spec: { replicas } }`。
 * 后端 /k8s-api/:clusterId/*path 支持 PATCH（service/k8s_proxy_controller.go 的 patch 分支），
 * 会把 method 与请求体原样转给 apiserver，Content-Type 用默认的 application/json
 * （apiserver 对 JSON 体按 merge patch 处理）。
 */
/**
 * PATCH 的请求配置（把两个易踩点集中在一处，便于单测锁住）。
 *
 * ① apiserver **不接受** `application/json` 的 PATCH（回 415），
 *    merge patch 必须显式 `application/merge-patch+json`（43 实测：带了对 scale 子资源 200）；
 * ② method 固定小写 `patch`（axios 会规范成 PATCH）。
 */
export function mergePatchConfig(body: any) {
  return {
    data: body,
    headers: { 'Content-Type': 'application/merge-patch+json' as const },
    method: 'patch' as const,
  };
}

/** 拼出 /k8s-api 代理下的对象路径（单独导出以便单测断言）。 */
export function k8sApiPath(clusterId: string, path: string): string {
  return `/k8s-api/${clusterId}${path}`;
}

export function k8sPatchPath(clusterId: string, path: string, body: any) {
  // ⚠️ 两个易踩点（都实测踩过）：
  //   ① request 的签名是 (url, config)：url 单独传，method/data 放 config，
  //      写成 request({url, ...}) 会 TS 报错、运行时把对象当 url；
  //   ② PATCH 必须带 **patch 专用 Content-Type**：apiserver 不接受
  //      `application/json` 的 PATCH（415），merge patch 要显式写
  //      `application/merge-patch+json`（43 实测：带了对 scale 子资源 200）。
  return requestClient.request<any>(
    k8sApiPath(clusterId, path),
    mergePatchConfig(body),
  );
}

/**
 * JSON Patch（RFC 6902，数组形式的 op/path/value）请求配置。
 *
 * 用途：节点「清空节点」（原版实测 30895，2026-12-18）第一步就是
 *   `PATCH /api/v1/nodes/<name>`，Content-Type `application/json-patch+json`，
 *   body `[{"op":"add","path":"/spec/unschedulable","value":true}]`。
 * 注意：与 mergePatchConfig 的 Content-Type 不同（apiserver 按 Content-Type 分派）。
 */
export function jsonPatchConfig(body: any) {
  return {
    data: body,
    headers: { 'Content-Type': 'application/json-patch+json' as const },
    method: 'patch' as const,
  };
}

/** JSON Patch 一个对象（op 数组）。 */
export function k8sJsonPatchPath(clusterId: string, path: string, body: any) {
  return requestClient.request<any>(
    k8sApiPath(clusterId, path),
    jsonPatchConfig(body),
  );
}

/**
 * 驱逐一个容器组（Eviction 子资源，policy/v1）。
 *
 * 原版实测（30895，节点「清空节点」）：逐 Pod
 *   `POST /api/v1/namespaces/<ns>/pods/<name>/eviction`，Content-Type application/json，
 *   body `{ apiVersion:'policy/v1', kind:'Eviction', metadata:{name,namespace}, deleteOptions }`。
 *   deleteOptions：Force⇒`propagationPolicy:'Orphan'`；自定义宽限⇒`gracePeriodSeconds:N`；
 *   默认⇒`{}`（仍带 deleteOptions 键）。
 */
export function k8sEvictPod(
  clusterId: string,
  namespace: string,
  name: string,
  deleteOptions: Record<string, unknown>,
) {
  return requestClient.post<any>(
    k8sApiPath(
      clusterId,
      `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(name)}/eviction`,
    ),
    {
      apiVersion: 'policy/v1',
      kind: 'Eviction',
      metadata: { name, namespace },
      deleteOptions,
    },
  );
}

/** DELETE 一个对象。 */
export function k8sDeletePath(clusterId: string, path: string, uid?: string) {
  // 防止列表加载后同名对象被删除并重建。
  return requestClient.delete<any>(
    k8sApiPath(clusterId, path),
    uid
      ? {
          data: {
            apiVersion: 'v1',
            kind: 'DeleteOptions',
            preconditions: { uid },
          },
        }
      : undefined,
  );
}

/**
 * DELETE 一个对象，并把 DeleteOptions 作为 **query 参数**带上。
 *
 * 原版依据（kuboard v4.3.7.1 bundle，HandleDeleteDialog 的 ok()）：
 *   `params = {...request.params, propagationPolicy, gracePeriodSeconds}`
 * ⇒ 删除意图（宽限期 / 波及策略）走 query，而不是请求体。
 * 后端代理 /k8s-api/:clusterId/*path 会原样转发 query（biz/service/k8s_proxy.go：
 * 转发面 = 原始路径 + query），所以这里照原版口径发即可。
 */
export function k8sDeleteObjectPath(
  clusterId: string,
  path: string,
  options: Record<string, string> = {},
) {
  return requestClient.delete<any>(`/k8s-api/${clusterId}${path}`, {
    params: options,
  });
}
