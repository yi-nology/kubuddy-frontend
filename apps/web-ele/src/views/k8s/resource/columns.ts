/**
 * K8s 资源描述表（schema 驱动）。
 *
 * 原版每个 K8s 资源有独立组件、自己的列定义；vben 化后收敛成
 * 「一套通用资源页 + 一张描述表」⇒ 新增资源类型只需在这里加一行。
 *
 * ⚠️ 列名对齐原版页面表头（语义对拍门按「原版有、复刻没有」的标签判红，
 *    列名即标签）⇒ 改列名要同步原版语义。
 */

/** 资源列定义。 */
export interface ResourceColumn {
  field: string;
  /** vxe-table 的插槽声明（default ⇒ 渲染具名插槽）。 */
  slots?: Record<string, string>;
  title: string;
  width?: number;
}

/** 默认列（未登记的资源类型）。 */
export const DEFAULT_COLUMNS: ResourceColumn[] = [
  { field: 'name', title: '名称', width: 240 },
  { field: 'namespace', title: '命名空间', width: 160 },
  { field: 'createdAt', title: '创建时间', width: 200 },
];

/** 各资源类型的列定义（与后端 menu-k8s.yaml 的 56 类资源一一对应）。 */
export const RESOURCE_COLUMNS: Record<string, ResourceColumn[]> = {
  clusterrolebindings: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'roleRef', title: '角色引用', width: 220 },
    { field: 'subjects', title: '主体', width: 240 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  clusterroles: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'ruleCount', title: '规则数', width: 110 },
    { field: 'labels', title: '标签', width: 200 },
    { field: 'annotations', title: '注解', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  configmaps: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'dataCount', title: '数据条目', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  cronjobs: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'schedule', title: '调度', width: 180 },
    { field: 'suspend', title: '挂起', width: 100 },
    { field: 'active', title: '活动', width: 100 },
    { field: 'lastScheduleTime', title: '上次调度', width: 180 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  csidrivers: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'attachRequired', title: '需要挂载', width: 120 },
    { field: 'podInfoOnMount', title: '挂载 Pod 信息', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  csinodes: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'driver', title: '驱动', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  csistoragecapacities: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'storageCapacity', title: '容量', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  customresourcedefinitions: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'group', title: '组', width: 240 },
    { field: 'versions', title: '版本', width: 200 },
    { field: 'scope', title: '范围', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  daemonsets: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'namespace', title: '命名空间', width: 160 },
    { field: 'desiredNumberScheduled', title: '计划调度数', width: 120 },
    { field: 'numberReady', title: '就绪数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 200 },
  ],
  deployments: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'namespace', title: '命名空间', width: 160 },
    { field: 'replicas', title: '副本数', width: 100 },
    { field: 'readyReplicas', title: '就绪副本数', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 200 },
  ],
  endpointslices: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'addressType', title: '地址类型', width: 140 },
    { field: 'endpointCount', title: '端点数', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  events: [
    { field: 'name', title: '名称', width: 220 },
    { field: 'namespace', title: '命名空间', width: 160 },
    { field: 'type', title: '类型', width: 110 },
    { field: 'reason', title: '原因', width: 160 },
    { field: 'count', title: '次数', width: 90 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  flowschemas: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'matchingPrecedence', title: '匹配优先级', width: 140 },
    {
      field: 'priorityLevelConfiguration',
      title: '优先级级别配置',
      width: 200,
    },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  gatewayclasses: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'controllerName', title: '控制器名称', width: 220 },
    { field: 'description', title: '描述', width: 240 },
    { field: 'parametersRef', title: '参数引用', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  gateways: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'gatewayClassName', title: '网关类', width: 200 },
    { field: 'addresses', title: '地址', width: 220 },
    { field: 'listeners', title: '监听器', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  grpcroutes: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'parentRefs', title: '父级', width: 220 },
    { field: 'rules', title: '规则数', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  horizontalpodautoscalers: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'targetRef', title: '目标', width: 220 },
    { field: 'minReplicas', title: '最小副本', width: 120 },
    { field: 'maxReplicas', title: '最大副本', width: 120 },
    { field: 'currentReplicas', title: '当前副本', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  httproutes: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'hostnames', title: '主机名', width: 240 },
    { field: 'parentRefs', title: '父级', width: 220 },
    { field: 'rules', title: '规则数', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  ingressclasses: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'controller', title: '控制器', width: 220 },
    { field: 'isDefault', title: '默认 IngressClass', width: 170 },
    { field: 'parameters', title: '参数', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  ingresses: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'className', title: '类', width: 160 },
    { field: 'hosts', title: '主机', width: 240 },
    { field: 'rules', title: '规则数', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  jobs: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'succeeded', title: '已完成', width: 110 },
    { field: 'active', title: '运行中', width: 110 },
    { field: 'duration', title: '持续时间', width: 130 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  leases: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'holderIdentity', title: '持有者', width: 220 },
    { field: 'leaseDuration', title: '租期', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  limitranges: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'limitCount', title: '限制项', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  mutatingwebhookconfigurations: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'webhookCount', title: 'Webhook 数', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  namespaces: [
    { field: 'name', title: '名称', width: 220 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'labels', title: '标签', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  networkpolicies: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'podSelector', title: 'Pod 选择器', width: 220 },
    { field: 'policyTypes', title: '策略类型', width: 180 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  nodes: [
    { field: 'name', title: '名称', width: 200 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'unschedulable', title: '调度', width: 100 },
    { field: 'kubeletVersion', title: '版本', width: 120 },
    { field: 'internalIP', title: '内部 IP', width: 150 },
    { field: 'cpu', title: 'CPU 容量', width: 110 },
    { field: 'memory', title: '内存容量', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  persistentvolumeclaims: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'volumeName', title: '存储卷', width: 200 },
    { field: 'storageClass', title: '存储类', width: 180 },
    { field: 'capacity', title: '需求容量', width: 120 },
    { field: 'accessModes', title: '读写模式', width: 160 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  persistentvolumes: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'capacity', title: '容量', width: 120 },
    { field: 'accessModes', title: '访问模式', width: 160 },
    { field: 'reclaimPolicy', title: '回收策略', width: 140 },
    { field: 'storageClass', title: '存储类', width: 180 },
    { field: 'volumeType', title: '卷类型', width: 160 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  poddisruptionbudgets: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'minAvailable', title: '最小可用', width: 120 },
    { field: 'maxUnavailable', title: '允许中断', width: 120 },
    { field: 'currentHealthy', title: '健康', width: 100 },
    { field: 'desiredHealthy', title: '期望', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  pods: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'namespace', title: '命名空间', width: 160 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'podIP', title: 'Pod IP', width: 150 },
    { field: 'nodeName', title: '节点', width: 190 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  podschedulingreadiness: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  priorityclasses: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'value', title: '优先级值', width: 120 },
    { field: 'globalDefault', title: '全局默认', width: 130 },
    { field: 'preemptionPolicy', title: '抢占策略', width: 140 },
    { field: 'description', title: '描述', width: 240 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  prioritylevelconfigurations: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'type', title: '类型', width: 140 },
    { field: 'value', title: '数值', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  referencegrants: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'from', title: 'From', width: 200 },
    { field: 'to', title: 'To', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  replicasets: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'namespace', title: '命名空间', width: 160 },
    { field: 'replicas', title: '副本数', width: 100 },
    { field: 'readyReplicas', title: '就绪副本数', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 200 },
  ],
  resourceclaims: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  resourceclaimtemplates: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  resourcequotas: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'hardCPU', title: 'CPU 硬限制', width: 140 },
    { field: 'hardMemory', title: '内存硬限制', width: 140 },
    { field: 'hardStorage', title: '存储请求', width: 140 },
    { field: 'hardObjects', title: '对象计数', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  resourceslices: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'driver', title: '驱动', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  rolebindings: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'roleRef', title: '角色引用', width: 220 },
    { field: 'subjects', title: '主体', width: 240 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  roles: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'ruleCount', title: '规则数', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  runtimeclasses: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'handler', title: '处理器', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  secrets: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'type', title: '类型', width: 180 },
    { field: 'dataCount', title: '数据条目', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  serviceaccounts: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'autoMountToken', title: '自动挂载 SA Token', width: 180 },
    { field: 'secretCount', title: '引用 Secret', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  services: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'namespace', title: '命名空间', width: 160 },
    { field: 'serviceType', title: '类型', width: 110 },
    { field: 'clusterIP', title: 'Cluster IP', width: 150 },
    { field: 'createdAt', title: '创建时间', width: 200 },
  ],
  statefulsets: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'namespace', title: '命名空间', width: 160 },
    { field: 'replicas', title: '副本数', width: 100 },
    { field: 'readyReplicas', title: '就绪副本数', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 200 },
  ],
  storageclasses: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'provisioner', title: '制备器', width: 200 },
    { field: 'reclaimPolicy', title: '回收策略', width: 140 },
    { field: 'bindingMode', title: '绑定模式', width: 140 },
    { field: 'labels', title: '标签', width: 200 },
    { field: 'annotations', title: '注解', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  tcproutes: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'parentRefs', title: '父级', width: 220 },
    { field: 'rules', title: '规则数', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  tlsroutes: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'parentRefs', title: '父级', width: 220 },
    { field: 'rules', title: '规则数', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  udproutes: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'parentRefs', title: '父级', width: 220 },
    { field: 'rules', title: '规则数', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  validatingadmissionpolicies: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'validationActions', title: '校验动作', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  validatingadmissionpolicybindings: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'policyName', title: '策略名称', width: 220 },
    { field: 'validationActions', title: '校验动作', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  validatingwebhookconfigurations: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'webhookCount', title: 'Webhook 数', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  volumeattachments: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'attacher', title: '挂载者', width: 200 },
    { field: 'nodeName', title: '节点', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  volumesnapshotclasses: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'driver', title: '驱动', width: 200 },
    { field: 'deletionPolicy', title: '删除策略', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
  volumesnapshots: [
    { field: 'name', title: '名称', width: 240 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'volumeSnapshotClassName', title: '快照类', width: 180 },
    { field: 'sourceVolumeName', title: '源存储卷', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 180 },
  ],
};

/** 取某资源类型的列定义。 */
export function columnsOf(resource: string): ResourceColumn[] {
  return RESOURCE_COLUMNS[resource] ?? DEFAULT_COLUMNS;
}

/**
 * Kubernetes 官方「API 参考」链接。
 *
 * 依据对象自身的 apiVersion 推导（core 组是 'v1'，其余是 'group/version'）
 * ⇒ 同一个资源在不同集群（不同版本）也能给出正确链接。
 */
export function apiRefUrl(apiVersion: string, resource: string): string {
  const group = apiVersion.includes('/') ? apiVersion.split('/')[0] : '';
  const version = apiVersion.includes('/')
    ? apiVersion.split('/')[1]
    : apiVersion;
  const prefix = group
    ? `https://kubernetes.io/docs/reference/generated/kubernetes-api/${group}/${version}/${resource}/`
    : `https://kubernetes.io/docs/reference/generated/kubernetes-api/${version}/${resource}/`;
  return prefix;
}

/** 官方概念文档链接（无专属文档时回落到 API 参考）。 */
const OFFICIAL_DOCS: Record<string, string> = {
  clusterrolebindings:
    'https://kubernetes.io/docs/reference/access-authn-authz/rbac/#clusterrolebinding-and-rolebinding',
  clusterroles:
    'https://kubernetes.io/docs/reference/access-authn-authz/rbac/#clusterrole-and-role',
  configmaps: 'https://kubernetes.io/docs/concepts/configuration/configmap/',
  cronjobs:
    'https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/',
  daemonsets:
    'https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/',
  deployments:
    'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/',
  horizontalpodautoscalers:
    'https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/',
  ingressclasses:
    'https://kubernetes.io/docs/concepts/services-networking/ingress/#ingress-class',
  ingresses: 'https://kubernetes.io/docs/concepts/services-networking/ingress/',
  jobs: 'https://kubernetes.io/docs/concepts/workloads/controllers/job/',
  limitranges:
    'https://kubernetes.io/docs/concepts/policy/resource-quotas/#limitrange',
  namespaces:
    'https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/',
  networkpolicies:
    'https://kubernetes.io/docs/concepts/services-networking/network-policies/',
  nodes: 'https://kubernetes.io/docs/concepts/architecture/nodes/',
  persistentvolumeclaims:
    'https://kubernetes.io/docs/concepts/storage/persistent-volumes/#persistentvolumeclaims',
  persistentvolumes:
    'https://kubernetes.io/docs/concepts/storage/persistent-volumes/',
  poddisruptionbudgets:
    'https://kubernetes.io/docs/tasks/run-application/configure-pdb/',
  pods: 'https://kubernetes.io/docs/concepts/workloads/pods/',
  priorityclasses:
    'https://kubernetes.io/docs/concepts/scheduling-eviction/pod-priority-preemption/',
  resourcequotas: 'https://kubernetes.io/docs/concepts/policy/resource-quotas/',
  roles:
    'https://kubernetes.io/docs/reference/access-authn-authz/rbac/#role-and-clusterrole',
  rolebindings:
    'https://kubernetes.io/docs/reference/access-authn-authz/rbac/#clusterrolebinding-and-rolebinding',
  secrets: 'https://kubernetes.io/docs/concepts/configuration/secret/',
  serviceaccounts:
    'https://kubernetes.io/docs/concepts/security/service-accounts/',
  services: 'https://kubernetes.io/docs/concepts/services-networking/service/',
  statefulsets:
    'https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/',
  storageclasses:
    'https://kubernetes.io/docs/concepts/storage/storage-classes/',
  validatingwebhookconfigurations:
    'https://kubernetes.io/docs/reference/access-authn-authz/extensible-admission-controllers/',
};

/** 取某资源类型的官方文档链接。 */
export function officialDocUrl(resource: string, apiVersion: string): string {
  return OFFICIAL_DOCS[resource] ?? apiRefUrl(apiVersion || 'v1', resource);
}

/** 对象里取数组长度（数组为空时返回 0）。 */
function arrLen(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/** k/v 集合 ⇒ 'k=v, k2=v2'（原版「标签/注解」列的展示形态）。 */
function kvText(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  return Object.entries(value as Record<string, unknown>)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
}

/** 布尔 ⇒ 是/否（与原版中文列值一致）。 */
function yesNo(value: unknown): string {
  if (value === true) return '是';
  if (value === false) return '否';
  return '';
}

/** spec.hard 里按多个候选键取值（资源配额的不同写法）。 */
function hardValue(
  hard: Record<string, unknown> | undefined,
  keys: string[],
): string {
  if (!hard) return '';
  for (const key of keys) {
    const v = hard[key];
    if (v !== undefined && v !== null && v !== '') return String(v);
  }
  return '';
}

/**
 * 原始 K8s 对象 ⇒ 扁平行模型（表格列用扁平字段，避免深层路径取值）。
 *
 * 每种资源的列都从这张表取；新增列 ⇒ 在这里补一个派生字段。
 */
export function toRow(obj: any, clusterName: string): Record<string, any> {
  const meta = obj?.metadata ?? {};
  const status = obj?.status ?? {};
  const spec = obj?.spec ?? {};
  const addresses = status.addresses ?? [];
  const internalIP =
    addresses.find((a: any) => a?.type === 'InternalIP')?.address ?? '';
  const labels = meta.labels ?? {};
  const involved = obj?.involvedObject ?? {};
  const apiVersion = obj?.apiVersion ?? '';
  const resource = String(obj?.kind ?? '')
    .toLowerCase()
    .replace(/s$/, '');
  const hard = spec.hard ?? {};
  const volumeSource = spec.persistentVolumeSource ?? {};
  const volumeType = Object.keys(volumeSource)[0] ?? spec.volumeType ?? '';
  const apiRef = apiRefUrl(apiVersion || 'v1', resource);
  return {
    __raw: obj,
    accessModes: (spec.accessModes ?? []).join(', '),
    active: arrLen(status.active ?? spec.jobTemplate?.spec?.active),
    annotations: kvText(meta.annotations),
    apiRefUrl: apiRef,
    attachRequired: yesNo(spec.attachRequired),
    attacher: spec.attacher ?? '',
    autoMountToken: yesNo(spec.automountServiceAccountToken),
    bindingMode: spec.volumeBindingMode ?? '',
    capacity: spec.capacity?.storage ?? status.capacity?.storage ?? '',
    cluster: obj?.cluster || clusterName,
    clusterIP: spec.clusterIP ?? '',
    controller: spec.controller ?? '',
    controllerName: spec.controllerName ?? '',
    count: obj?.count ?? '',
    createdAt: meta.creationTimestamp ?? '',
    currentHealthy: status.currentHealthy ?? '',
    currentReplicas: status.currentReplicas ?? '',
    dataCount: Object.keys(obj?.data ?? {}).length,
    deletionPolicy: spec.deletionPolicy ?? '',
    description: spec.description ?? '',
    desiredHealthy: status.desiredHealthy ?? '',
    driver: spec.driver ?? '',
    duration: status.duration ?? '',
    endpointCount: arrLen(obj?.endpoints),
    from: (obj?.from ?? [])
      .map((f: any) => `${f?.namespace ?? ''}/${f?.name ?? ''}`)
      .join(', '),
    globalDefault: yesNo(spec.globalDefault),
    group: spec.group ?? '',
    hardCPU: hardValue(hard, ['requests.cpu', 'cpu', 'limits.cpu']),
    hardMemory: hardValue(hard, ['requests.memory', 'memory', 'limits.memory']),
    hardObjects: hardValue(hard, [
      'count/pods',
      'pods',
      'count/deployments.apps',
      'services',
      'secrets',
      'configmaps',
    ]),
    hardStorage: hardValue(hard, ['requests.storage', 'storage']),
    holderIdentity: spec.holderIdentity ?? '',
    hostnames: (obj?.hostnames ?? []).join(', '),
    internalIP,
    involvedObject: [involved.kind, involved.name].filter(Boolean).join(' / '),
    isDefault:
      meta.annotations?.['ingressclass.kubernetes.io/is-default-class'] ===
      'true'
        ? '是'
        : '',
    kubeletVersion: status.nodeInfo?.kubeletVersion ?? '',
    labels: kvText(labels),
    lastScheduleTime: status.lastScheduleTime ?? '',
    limitCount: arrLen(spec.limits),
    listeners: arrLen(spec.listeners),
    matchingPrecedence: spec.priority ?? '',
    maxReplicas: spec.maxReplicas ?? '',
    minAvailable: spec.minAvailable ?? '',
    minReplicas: spec.minReplicas ?? '',
    name: meta.name ?? '',
    namespace: meta.namespace ?? '',
    nodeName: spec.nodeName ?? '',
    numberReady: status.numberReady ?? '',
    officialDocUrl: officialDocUrl(resource, apiVersion),
    parameters: spec.parameters ? '有' : '',
    parentRefs: (spec.parentRefs ?? [])
      .map((p: any) => p?.name ?? '')
      .join(', '),
    phase: status.phase ?? '',
    podInfoOnMount: yesNo(spec.podInfoOnMount),
    podIP: status.podIP ?? '',
    podSelector: kvText(spec.podSelector?.matchLabels),
    policyName: spec.policyName ?? '',
    policyTypes: (spec.policyTypes ?? []).join(', '),
    preemptionPolicy: spec.preemptionPolicy ?? '',
    priorityLevelConfiguration: spec.priorityLevelConfiguration?.name ?? '',
    provisioner: spec.provisioner ?? '',
    readyReplicas: status.readyReplicas ?? '',
    reason: obj?.reason ?? '',
    reclaimPolicy: spec.reclaimPolicy ?? '',
    replicas: spec.replicas ?? '',
    roleRef: spec.roleRef?.name ?? '',
    ruleCount: arrLen(spec.rules),
    schedule: spec.schedule ?? '',
    scope: spec.scope ?? '',
    secretCount: arrLen(obj?.secrets),
    sourceVolumeName: spec.source?.persistentVolumeClaimName ?? '',
    storageCapacity: spec.capacity?.storage ?? '',
    storageClass: spec.storageClassName ?? '',
    subjects: (spec.subjects ?? [])
      .map((s: any) => `${s?.kind ?? ''}/${s?.name ?? ''}`)
      .join(', '),
    succeeded: status.succeeded ?? '',
    suspend: yesNo(spec.suspend),
    targetRef: spec.scaleTargetRef
      ? `${spec.scaleTargetRef.kind}/${spec.scaleTargetRef.name}`
      : '',
    type: obj?.type ?? spec.type ?? '',
    unschedulable: spec.unschedulable ? '否' : '是',
    validationActions: (spec.validationActions ?? []).join(', '),
    value: spec.value ?? '',
    volumeName: spec.volumeName ?? '',
    volumeSnapshotClassName: spec.volumeSnapshotClassName ?? '',
    volumeType,
    webhookCount: arrLen(obj?.webhooks),
    versions: (spec.versions ?? []).map((v: any) => v?.name ?? '').join(', '),
  };
}
