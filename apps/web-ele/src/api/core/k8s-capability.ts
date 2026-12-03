import { requestClient } from '#/api/request';

/**
 * K8s 能力探测（对应上游 `K8sCapabilityController.getCapabilities`）。
 *
 * 上游真相源：
 *   - cn/kuboard/cluster/K8sCapabilityController.java:44-70；
 *   - 原版 bundle `k8sCapability-BhsBjZI1.js`（Pinia store：按集群缓存能力）、
 *     `useK8sCapability-CNibDYLA.js`（`feat/apiVersion/cacheable/can/version` 五个读取器）；
 *   - 能力探测结果被 Job / CronJob / DaemonSet / NetworkPolicy / VolumeClaimTemplate
 *     等 8+ 个表单用来决定「某个字段在当前集群上是否可用」。
 *
 * ⚠️ 语义要点：
 *   - `features` 是**逗号分隔**的列表（上游 `@RequestParam String features`）；
 *     不传 ⇒ 后端用 DEFAULT_FEATURES 全量探测；
 *   - 集群不存在 ⇒ **HTTP 404 + body.code=10001**（状态码与业务码不一致，
 *     `writeCapabilityError` 有意如此），不是 4xx 统一信封；
 *   - 全部命中服务端缓存时响应带 `X-Cache-Hit: true`。
 */

/** 单个能力的探测结果（对应后端 `capabilityEntryPayload`）。 */
export interface CapabilityEntry {
  /** 能力名（与请求里的 feature 同名）。 */
  name?: string;
  /** 探测结论值（类型随能力而变：bool / string / 对象）。 */
  value?: unknown;
  /** 判定方式（后端 capabilityEntry.Decision）。 */
  decision?: string;
  /** 判定过程说明（仅在有内容时出现）。 */
  decisionLog?: string;
}

/** 能力探测响应（`KuboardResponse<K8sCapabilityResponse>` 的 data 段）。 */
export interface K8sCapabilityResponse {
  capabilities?: Record<string, CapabilityEntry>;
  /** 集群版本（取不到时为上游的兜底值）。 */
  clusterVersion?: string;
  clusterId?: string;
  timestamp?: string;
}

/**
 * 上游 `K8sCapabilityRegistry.DEFAULT_FEATURES`（26 项）。
 *
 * 与 `useK8sCapability-CNibDYLA.js` 里的数组**逐项一致**（顺序也一致）——
 * 顺序影响请求 URL，进而影响服务端缓存键，所以照抄不重排。
 */
export const K8S_CAPABILITY_FEATURES: readonly string[] = [
  'policy.eviction',
  'flowcontrol.flowschemas',
  'portforward.protocol',
  'pod.ephemeralContainer',
  'helm.binary',
  'storage.readWriteOncePod',
  'admission.psa',
  'apiextensions.crd.v1',
  'service.appProtocol',
  'service.publishNotReadyAddresses',
  'service.sessionAffinityConfig',
  'service.internalTrafficPolicy',
  'service.ipFamilyPolicy',
  'service.loadBalancerClass',
  'service.allocateLoadBalancerNodePorts',
  'service.healthCheckNodePort',
  'service.trafficDistribution',
  'prometheus.installed',
  'metrics.server.installed',
  'statefulset.ordinals',
  'statefulset.pvcRetentionPolicy',
  'daemonset.maxSurge',
  'cronjob.timeZone',
  'job.backoffLimitPerIndex',
  'job.podReplacementPolicy',
  'job.podFailurePolicy',
];

/**
 * 探测集群能力（GET /api/cluster.kubuddy.cn/v4/k8s-capability）。
 *
 * @param params.clusterId 集群 uid（必填；缺失后端 400）
 * @param params.features  逗号分隔的能力名；不传 ⇒ 全量默认清单
 */
export function getCapabilities(params: {
  clusterId: string;
  features?: string;
}) {
  return requestClient.get<K8sCapabilityResponse>(
    '/api/cluster.kubuddy.cn/v4/k8s-capability',
    { params },
  );
}
