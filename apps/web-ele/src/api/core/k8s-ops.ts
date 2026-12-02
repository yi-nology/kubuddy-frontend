import { requestClient } from '#/api/request';

/**
 * K8s 运维动作：重启工作负载 / 修改镜像 tag / 注入调试容器 / 节点 Shell。
 *
 * 上游真相源：
 *   - cn/kuboard/k8s/cd/CdController.java:44-60（update-image-tag）
 *     :62-70（restart-workload）；两个端点的 **dryRun 是 query 参数**
 *     （@RequestParam(value = "dryRun")），body 里的 dryRun 会被 query 覆盖。
 *   - cn/kuboard/k8s/cd/model/UpdateImageTagRequest.java（images: Map<容器名, tag>）
 *   - cn/kuboard/k8s/cd/model/RestartWorkloadRequest.java（cluster/kind/namespace/name）
 *   - cn/kuboard/k8s/shell/PodDebugContainerController.java:44-52（注入调试容器）
 *   - cn/kuboard/k8s/shell/model/DebugContainerRequest.java
 *     （clusterId/namespace/podName/containerName/image/command/securityContext）
 *   - cn/kuboard/k8s/shell/NodeShellController.java:44-78（start / cleanup / listActive）
 *   - cn/kuboard/k8s/shell/NodeShellService.java:45-46
 *     （默认镜像 nicolaka/netshoot、默认命名空间 kube-system）
 */

/** 工作负载目标（kind 取上游枚举值：deployments / statefulsets / daemonsets）。 */
export interface CdWorkloadTarget {
  cluster: string;
  kind: string;
  namespace: string;
  name: string;
}

/** 修改镜像 tag 的入参（images = 容器名 → 新 tag）。 */
export interface UpdateImageTagBody extends CdWorkloadTarget {
  images: Record<string, string>;
}

/** 注入调试容器的入参。 */
export interface DebugContainerBody {
  clusterId: string;
  namespace: string;
  podName: string;
  containerName: string;
  image: string;
  command: string[];
  securityContext: Record<string, unknown>;
}

/** 注入调试容器的结果（对齐上游的 Map 响应）。 */
export interface DebugContainerResult {
  podName?: string;
  containerName?: string;
  execUrl?: string;
}

/** 节点 Shell 会话项（对齐上游 NodeShellListItem）。 */
export interface NodeShellItem {
  containerName?: string;
  createdAt?: number;
  createdBy?: string;
  image?: string;
  lastActiveAt?: number;
  namespace?: string;
  nodeName?: string;
  podName?: string;
  status?: string;
}

/** 启动节点 Shell 的结果（对齐上游 StartNodeShellResult）。 */
export interface NodeShellStartResult {
  containerName?: string;
  containerReady?: boolean;
  createdAt?: number;
  execUrl?: string;
  expiresAt?: number;
  image?: string;
  namespace?: string;
  nodeName?: string;
  podName?: string;
  status?: string;
}

/** dryRun 走 query 参数（上游的 @RequestParam），body 里不再带。 */
function dryRunQuery(dryRun?: boolean): string {
  return dryRun ? '?dryRun=true' : '';
}

/** 重启工作负载（POST /api/cd.kubuddy.cn/v4/restart-workload）。 */
export function restartWorkload(body: CdWorkloadTarget, dryRun?: boolean) {
  return requestClient.post<Record<string, unknown>>(
    `/api/cd.kubuddy.cn/v4/restart-workload${dryRunQuery(dryRun)}`,
    body,
  );
}

/** 修改工作负载镜像 tag（POST /api/cd.kubuddy.cn/v4/update-image-tag）。 */
export function updateImageTag(body: UpdateImageTagBody, dryRun?: boolean) {
  return requestClient.post<Record<string, unknown>>(
    `/api/cd.kubuddy.cn/v4/update-image-tag${dryRunQuery(dryRun)}`,
    body,
  );
}

/** 注入调试容器（POST /api/cluster.kubuddy.cn/v4/pods/ephemeral-containers）。 */
export function injectDebugContainer(body: DebugContainerBody) {
  return requestClient.post<DebugContainerResult>(
    '/api/cluster.kubuddy.cn/v4/pods/ephemeral-containers',
    body,
  );
}

/** 列取活跃的节点 Shell 会话（GET /api/cluster.kubuddy.cn/v4/node-shell）。 */
export function listNodeShells(params: { clusterId: string; node?: string }) {
  return requestClient.get<NodeShellItem[]>(
    '/api/cluster.kubuddy.cn/v4/node-shell',
    { params },
  );
}

/** 启动节点 Shell（POST /api/cluster.kubuddy.cn/v4/node-shell/start）。 */
export function startNodeShell(body: {
  clusterId: string;
  containerName?: string;
  image?: string;
  namespace?: string;
  nodeName: string;
}) {
  return requestClient.post<NodeShellStartResult>(
    '/api/cluster.kubuddy.cn/v4/node-shell/start',
    body,
  );
}

/**
 * 集群节点项（list-nodes 返回的是 **apiserver 的 NodeList 原生体**，无 KuBuddy 信封）。
 *
 * 上游真相源：`NodeSelectionNode-*.js` / `NodeSelectionMatchLabels-*.js` 都只用到
 * `metadata.name` / `metadata.labels` / `spec.taints` / `status.addresses`。
 */
export interface K8sNodeItem {
  metadata: {
    [key: string]: unknown;
    labels?: null | Record<string, string>;
    name: string;
  };
  spec?: {
    [key: string]: unknown;
    taints?: Array<{ effect?: string; key?: string }> | null;
  };
  status?: {
    [key: string]: unknown;
    addresses?: Array<{ address: string; type: string }> | null;
  };
}

/**
 * 列取集群节点（GET /api/k8s.kubuddy.cn/v4/list-nodes）。
 *
 * 上游签名（NodeInfoController.java:49-85）：`listNodes(clusterId, namespace, resource,
 * resourceName)` —— 后三个参数**只用于鉴权作用域判定**（命名空间级 / 集群级，verb=list），
 * 节点本身是原样 GET `/api/v1/nodes`、**不做任何过滤**。
 *
 * ⚠️ 响应**没有 `code` 段**（不是 KuBuddy 信封）⇒ `requestClient` 的拦截器按「无 code」
 * 判定把响应体原样返回（见 `api/request.ts` 的非信封分支）。
 */
export function listNodes(params: {
  apiGroup?: string;
  clusterId: string;
  namespace?: string;
  resource?: string;
  resourceName?: string;
}) {
  return requestClient.get<{ items?: K8sNodeItem[] }>(
    '/api/k8s.kubuddy.cn/v4/list-nodes',
    { params },
  );
}

/** 清理节点 Shell（DELETE /api/cluster.kubuddy.cn/v4/node-shell/{podName}）。 */
export function cleanupNodeShell(
  podName: string,
  params: { clusterId: string; namespace: string },
) {
  return requestClient.delete<{ deleted?: boolean; podName?: string }>(
    `/api/cluster.kubuddy.cn/v4/node-shell/${encodeURIComponent(podName)}`,
    { params },
  );
}
