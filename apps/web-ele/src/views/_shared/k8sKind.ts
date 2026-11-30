/**
 * K8s 对象类型 ⇄ 资源路径映射（导入 / 导出 K8S 对象共用）。
 *
 * 真相源：原版前端的「导入 K8S 对象」向导按对象 kind 决定落到哪个
 * apiserver 资源端点（apps/v1 deployments、networking.k8s.io/v1 ingresses …）。
 * 后端 /k8s-api/:clusterId/* 代理原样转发 ⇒ 前端只要拼对路径即可。
 */

/** 一个 kind 的落点信息。 */
export interface KindInfo {
  /** API group（'' = core/v1）。 */
  apiGroup: string;
  /** 是否命名空间级。 */
  namespaced: boolean;
  /** 资源名（复数）。 */
  resource: string;
}

/** 已支持的 kind ⇒ 落点。 */
export const KINDS: Record<string, KindInfo> = {
  ClusterRole: {
    apiGroup: 'rbac.authorization.k8s.io',
    namespaced: false,
    resource: 'clusterroles',
  },
  ClusterRoleBinding: {
    apiGroup: 'rbac.authorization.k8s.io',
    namespaced: false,
    resource: 'clusterrolebindings',
  },
  ConfigMap: { apiGroup: '', namespaced: true, resource: 'configmaps' },
  CronJob: { apiGroup: 'batch', namespaced: true, resource: 'cronjobs' },
  DaemonSet: { apiGroup: 'apps', namespaced: true, resource: 'daemonsets' },
  Deployment: { apiGroup: 'apps', namespaced: true, resource: 'deployments' },
  HorizontalPodAutoscaler: {
    apiGroup: 'autoscaling',
    namespaced: true,
    resource: 'horizontalpodautoscalers',
  },
  Ingress: {
    apiGroup: 'networking.k8s.io',
    namespaced: true,
    resource: 'ingresses',
  },
  Job: { apiGroup: 'batch', namespaced: true, resource: 'jobs' },
  Namespace: { apiGroup: '', namespaced: false, resource: 'namespaces' },
  NetworkPolicy: {
    apiGroup: 'networking.k8s.io',
    namespaced: true,
    resource: 'networkpolicies',
  },
  PersistentVolume: {
    apiGroup: '',
    namespaced: false,
    resource: 'persistentvolumes',
  },
  PersistentVolumeClaim: {
    apiGroup: '',
    namespaced: true,
    resource: 'persistentvolumeclaims',
  },
  ReplicaSet: { apiGroup: 'apps', namespaced: true, resource: 'replicasets' },
  Role: {
    apiGroup: 'rbac.authorization.k8s.io',
    namespaced: true,
    resource: 'roles',
  },
  RoleBinding: {
    apiGroup: 'rbac.authorization.k8s.io',
    namespaced: true,
    resource: 'rolebindings',
  },
  Secret: { apiGroup: '', namespaced: true, resource: 'secrets' },
  Service: { apiGroup: '', namespaced: true, resource: 'services' },
  ServiceAccount: {
    apiGroup: '',
    namespaced: true,
    resource: 'serviceaccounts',
  },
  StatefulSet: { apiGroup: 'apps', namespaced: true, resource: 'statefulsets' },
};

/** 取 kind 的落点；不支持的 kind 返回 undefined。 */
export function kindInfo(kind: string): KindInfo | undefined {
  return KINDS[kind];
}

/** 资源集合路径（不含对象名）。 */
export function collectionPath(info: KindInfo, namespace?: string): string {
  const base = info.apiGroup ? `/apis/${info.apiGroup}/v1` : '/api/v1';
  if (!info.namespaced) return `${base}/${info.resource}`;
  return `${base}/namespaces/${namespace || 'default'}/${info.resource}`;
}

/** 单对象路径。 */
export function objectPath(
  info: KindInfo,
  namespace: string | undefined,
  name: string,
): string {
  return `${collectionPath(info, namespace)}/${encodeURIComponent(name)}`;
}

/** 是否工作负载类（含 spec.replicas，可设置副本数）。 */
export function isWorkload(kind: string): boolean {
  return [
    'CronJob',
    'DaemonSet',
    'Deployment',
    'Job',
    'ReplicaSet',
    'StatefulSet',
  ].includes(kind);
}
