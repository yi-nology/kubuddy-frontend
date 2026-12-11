/**
 * K8s Kind → 图标资源（对齐原版 `KubeIcon` 组件的 kind → icon 映射表）。
 *
 * 原版 v4.3.7.1 的 `KubeIcon-p_uOn16C.js` 里是一张静态表：Kind → `/assets/svg/<file>.svg`。
 * 图标本体也是原版自带的同一批 SVG（Inkscape 导出的线框资源图标，六边形外框 + 资源图形），
 * 本轮把这 31 个文件原样落到 `public/assets/svg/`，于是节点卡的图标与原版**同源**，
 * 不再需要「六边形 + 首字母」的近似画法。
 *
 * 原版表里的怪癖一并照抄（保持 1:1）：
 * · `Node` 用的是命名空间图标（`ns-*.svg`）—— 原版没单独做 Node 图标；
 * · `MutatingWebhookConfiguration` / `ValidatingWebhookConfiguration` / `User` 共用 `user-*.svg`；
 * · 复数形态（`Pods` / `Deployments` …）与单数指向同一图标；
 * · `EndpointSlice` / `Endpoints` 共用 `ep-*.svg`，`IngressClass` 复用 `ing-*.svg`。
 */

/** Kind → 图标 URL（文件名与原版一致，便于逐个比对）。 */
const KIND_ICON: Record<string, string> = {
  ConfigMap: '/assets/svg/cm-BTQtW9S1.svg',
  ConfigMaps: '/assets/svg/cm-BTQtW9S1.svg',
  CronJob: '/assets/svg/cronjob-Du6yOxK_.svg',
  CronJobs: '/assets/svg/cronjob-Du6yOxK_.svg',
  DaemonSet: '/assets/svg/ds-F2JuLi10.svg',
  DaemonSets: '/assets/svg/ds-F2JuLi10.svg',
  Deployment: '/assets/svg/deploy-DimXLSNy.svg',
  Deployments: '/assets/svg/deploy-DimXLSNy.svg',
  EndpointSlice: '/assets/svg/ep-C1jKFjcs.svg',
  EndpointSlices: '/assets/svg/ep-C1jKFjcs.svg',
  Endpoints: '/assets/svg/ep-C1jKFjcs.svg',
  Gateway: '/assets/svg/gateway-BydmXojh.svg',
  Gateways: '/assets/svg/gateway-BydmXojh.svg',
  GatewayClass: '/assets/svg/gateway-BydmXojh.svg',
  GatewayClasses: '/assets/svg/gateway-BydmXojh.svg',
  Group: '/assets/svg/group-cA2RFYxW.svg',
  HorizontalPodAutoscaler: '/assets/svg/hpa-DgDvXjBJ.svg',
  HorizontalPodAutoscalers: '/assets/svg/hpa-DgDvXjBJ.svg',
  HPA: '/assets/svg/hpa-DgDvXjBJ.svg',
  Ingress: '/assets/svg/ing-DTdYAAly.svg',
  Ingresses: '/assets/svg/ing-DTdYAAly.svg',
  IngressClass: '/assets/svg/ing-DTdYAAly.svg',
  IngressClasses: '/assets/svg/ing-DTdYAAly.svg',
  Job: '/assets/svg/job-Dun-0u0v.svg',
  Jobs: '/assets/svg/job-Dun-0u0v.svg',
  JobSet: '/assets/svg/job-Dun-0u0v.svg',
  LimitRange: '/assets/svg/limits-2KhID8-2.svg',
  LimitRanges: '/assets/svg/limits-2KhID8-2.svg',
  MutatingWebhookConfiguration: '/assets/svg/user-B35FD8Jw.svg',
  Namespace: '/assets/svg/ns-CjFIj30p.svg',
  Namespaces: '/assets/svg/ns-CjFIj30p.svg',
  NetworkPolicy: '/assets/svg/netpol-DA8C2Jdk.svg',
  NetworkPolicies: '/assets/svg/netpol-DA8C2Jdk.svg',
  Node: '/assets/svg/ns-CjFIj30p.svg',
  Nodes: '/assets/svg/ns-CjFIj30p.svg',
  PersistentVolume: '/assets/svg/pv-B9oNyuCn.svg',
  PersistentVolumes: '/assets/svg/pv-B9oNyuCn.svg',
  PersistentVolumeClaim: '/assets/svg/pvc-IaULoke_.svg',
  PersistentVolumeClaims: '/assets/svg/pvc-IaULoke_.svg',
  Pod: '/assets/svg/pod-D_gBuA37.svg',
  Pods: '/assets/svg/pod-D_gBuA37.svg',
  PodDisruptionBudget: '/assets/svg/psp-OyvJJq8U.svg',
  PodDisruptionBudgets: '/assets/svg/psp-OyvJJq8U.svg',
  PDB: '/assets/svg/psp-OyvJJq8U.svg',
  ReplicaSet: '/assets/svg/rs-CmcQQ6DQ.svg',
  ReplicaSets: '/assets/svg/rs-CmcQQ6DQ.svg',
  ResourceQuota: '/assets/svg/quota-BMUae8M-.svg',
  ResourceQuotas: '/assets/svg/quota-BMUae8M-.svg',
  Role: '/assets/svg/role-DA-j3bGX.svg',
  Roles: '/assets/svg/role-DA-j3bGX.svg',
  ClusterRole: '/assets/svg/c-role-VR_rDmb4.svg',
  ClusterRoles: '/assets/svg/c-role-VR_rDmb4.svg',
  RoleBinding: '/assets/svg/rb-BeYzeAYe.svg',
  RoleBindings: '/assets/svg/rb-BeYzeAYe.svg',
  ClusterRoleBinding: '/assets/svg/crb-L2CEGnSI.svg',
  ClusterRoleBindings: '/assets/svg/crb-L2CEGnSI.svg',
  Secret: '/assets/svg/secret-CFlkg_0C.svg',
  Secrets: '/assets/svg/secret-CFlkg_0C.svg',
  Service: '/assets/svg/svc-C0_AWBXK.svg',
  Services: '/assets/svg/svc-C0_AWBXK.svg',
  ServiceAccount: '/assets/svg/sa-DeMZUrOj.svg',
  ServiceAccounts: '/assets/svg/sa-DeMZUrOj.svg',
  StatefulSet: '/assets/svg/sts-DufeGM9F.svg',
  StatefulSets: '/assets/svg/sts-DufeGM9F.svg',
  StorageClass: '/assets/svg/sc-Drid30kO.svg',
  StorageClasses: '/assets/svg/sc-Drid30kO.svg',
  User: '/assets/svg/user-B35FD8Jw.svg',
  ValidatingWebhookConfiguration: '/assets/svg/user-B35FD8Jw.svg',
  Volume: '/assets/svg/vol-iiCVTVsQ.svg',
  CustomResourceDefinition: '/assets/svg/crd-jind8aQ_.svg',
};

/** 该 Kind 有内置图标则返回图标 URL，否则返回 undefined（走首字母兜底）。 */
export function kindIconUrl(kind?: string): string | undefined {
  if (!kind) return undefined;
  return KIND_ICON[kind];
}

/**
 * 没有内置图标的 Kind 用首字母兜底（原版 `KubeIcon` 的 fallback：
 * 长度 ≤ 4 直接大写，否则按驼峰切分取首字母，最多 3 个）。
 */
export function kindInitials(kind: string = '?'): string {
  const k = kind || '?';
  if (k.length <= 4) return k.toUpperCase();
  return k
    .split(/(?=[A-Z])/)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
    .slice(0, 3);
}
