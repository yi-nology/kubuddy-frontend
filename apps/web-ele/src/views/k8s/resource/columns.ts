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
  /**
   * 最小宽度（不写死 width ⇒ 弹性列，吃掉剩余空间）。
   *
   * 原版「名称」列就是这种：20 环境实测 1600 视口下 120（撑到 min）、
   * 1920 视口下 336（吃掉剩余空间）⇒ 不能写死 width。
   */
  minWidth?: number;
}

/** 默认列（未登记的资源类型）。 */
export const DEFAULT_COLUMNS: ResourceColumn[] = [
  { field: 'name', minWidth: 120, title: '名称' },
  { field: 'namespace', title: '名称空间', width: 140 },
  { field: 'createdAt', title: '创建时间', width: 100 },
];

/** 各资源类型的列定义（与后端 menu-k8s.yaml 的 56 类资源一一对应）。 */
export const RESOURCE_COLUMNS: Record<string, ResourceColumn[]> = {
  clusterrolebindings: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'roleRef', title: '绑定角色', width: 220 },
    { field: 'subjectCount', title: '主体数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  clusterroles: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'ruleCount', title: '规则数', width: 110 },
    { field: 'roleScope', title: '权限范围', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  configmaps: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'immutable', title: '不可修改', width: 100 },
    { field: 'dataCount', title: '数据条目', width: 120 },
    { field: 'binaryCount', title: '二进制', width: 100 },
    { field: 'sizeText', title: '大小', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  cronjobs: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'schedule', title: '调度计划', width: 180 },
    { field: 'active', title: '活跃任务', width: 100 },
    { field: 'lastScheduleTime', title: '上次调度', width: 180 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  csidrivers: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  csinodes: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  csistoragecapacities: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  customresourcedefinitions: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'statusText', title: '状态', width: 120 },
    { field: 'group', title: 'API 组', width: 220 },
    { field: 'kind', title: 'Kind', width: 200 },
    { field: 'scope', title: '作用范围', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  daemonsets: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'ready', slots: { default: 'ready' }, title: '就绪', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  deployments: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'ready', slots: { default: 'ready' }, title: '就绪', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  endpointslices: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  events: [
    { field: 'name', title: '名称', width: 220 },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'type', title: '类型', width: 110 },
    { field: 'involvedObject', title: '关联对象', width: 200 },
    { field: 'reason', title: '原因', width: 160 },
    { field: 'count', title: '次数', width: 90 },
    { field: 'createdAt', title: '创建时间', width: 100 },
    { field: 'aliveText', title: '存活状态', width: 120 },
    { field: 'expireTime', title: '失效时间', width: 180 },
  ],
  flowschemas: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  gatewayclasses: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'controllerName', title: '控制器', width: 220 },
    { field: 'description', title: '描述', width: 240 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  gateways: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'gatewayClassName', title: '网关类', width: 200 },
    { field: 'listenerCount', title: '监听器', width: 120 },
    { field: 'addresses', title: '地址', width: 220 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  grpcroutes: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'hostnames', title: '主机名', width: 200 },
    { field: 'parentRefs', title: '父引用', width: 200 },
    { field: 'rules', title: '规则数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  horizontalpodautoscalers: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'statusText', title: '状态', width: 120 },
    { field: 'reference', title: 'Reference', width: 200 },
    { field: 'replicasText', title: '副本', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  httproutes: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'hostnames', title: '主机名', width: 200 },
    { field: 'parentRefs', title: '父引用', width: 200 },
    { field: 'rules', title: '规则数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  ingressclasses: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'isDefault', title: '默认类', width: 120 },
    { field: 'controller', title: '控制器', width: 220 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  ingresses: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'addresses', title: '入口地址', width: 200 },
    { field: 'pathsText', title: '路径 → 后端', width: 260 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  jobs: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'succeeded', title: '完成', width: 100 },
    { field: 'duration', title: '时长', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  leases: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    // 列头逐字对齐活体原版（2026-12-07 全量对拍实测：原版带空格/括号，复刻此前是驼峰无空格）
    { field: 'holderIdentity', title: 'Holder Identity', width: 220 },
    { field: 'leaseDuration', title: 'Lease Duration (s)', width: 150 },
    { field: 'renewTime', title: 'Renew Time', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  limitranges: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  mutatingwebhookconfigurations: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  namespaces: [
    { field: 'name', title: '名称', width: 220 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'labels', title: '标签', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  networkpolicies: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'policyTypes', title: '策略类型', width: 160 },
    { field: 'podSelector', title: '容器组选择器', width: 200 },
    { field: 'ingressRules', title: '入站规则', width: 110 },
    { field: 'egressRules', title: '出站规则', width: 110 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  nodes: [
    { field: 'name', title: '名称', width: 200 },
    // 角色：原版每个 node-role 渲染成一个 el-tag 徽章（不是逗号拼接的纯文本）
    {
      field: 'roleTags',
      slots: { default: 'roleTags' },
      title: '角色',
      width: 160,
    },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'unschedulable', title: '调度', width: 100 },
    { field: 'kubeletVersion', title: '版本', width: 140 },
    { field: 'internalIP', title: '内部 IP', width: 150 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  persistentvolumeclaims: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'storageClass', title: '存储类', width: 160 },
    { field: 'capacity', title: '容量', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  persistentvolumes: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'phase', title: '状态', width: 120 },
    { field: 'capacity', title: '容量', width: 120 },
    { field: 'storageClass', title: '存储类', width: 160 },
    { field: 'claimRef', title: '绑定到 PVC', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  poddisruptionbudgets: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  // 列宽取自 20 环境原版实测（1600 视口，2026-12-09）：
  //   勾选 56 / 展开 48 / 名称 120（**弹性列，min 120**）/ 集群 120 / 名称空间 140 /
  //   就绪 90 / 状态 100 / 重启 110 / 创建时间 100 / 操作 202（内容自适应，见 index.vue）
  pods: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'ready', slots: { default: 'ready' }, title: '就绪', width: 90 },
    {
      field: 'phase',
      slots: { default: 'phasePill' },
      title: '状态',
      width: 100,
    },
    {
      field: 'restarts',
      slots: { default: 'restartCell' },
      title: '重启',
      width: 110,
    },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  podschedulingreadiness: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  priorityclasses: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  prioritylevelconfigurations: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  referencegrants: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'from', title: '来源', width: 200 },
    { field: 'to', title: '目标', width: 200 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  replicasets: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'ready', slots: { default: 'ready' }, title: '就绪', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  resourceclaims: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  resourceclaimtemplates: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  resourcequotas: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  resourceslices: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  rolebindings: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'roleRef', title: '绑定角色', width: 220 },
    { field: 'subjectCount', title: '主体数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  roles: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'ruleCount', title: '规则数', width: 110 },
    { field: 'roleScope', title: '权限范围', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  runtimeclasses: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  secrets: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'type', title: '类型', width: 160 },
    { field: 'immutable', title: '不可修改', width: 100 },
    { field: 'dataCount', title: '数据条目', width: 120 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  serviceaccounts: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'secretRefs', title: '引用的 Secret', width: 200 },
    { field: 'imagePullSecrets', title: '镜像拉取 Secret', width: 180 },
    { field: 'autoMountToken', title: '自动挂载 Token', width: 160 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  services: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'serviceType', title: '类型', width: 110 },
    { field: 'clusterIP', title: '集群IP', width: 160 },
    { field: 'portsText', title: '端口', width: 180 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  statefulsets: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'ready', slots: { default: 'ready' }, title: '就绪', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  storageclasses: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'defaultClass', title: '默认存储类', width: 120 },
    { field: 'provisioner', title: '制备器', width: 200 },
    { field: 'reclaimPolicy', title: '回收策略', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  tcproutes: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'parentRefs', title: '父引用', width: 200 },
    { field: 'rules', title: '规则数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  tlsroutes: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'hostnames', title: '主机名', width: 200 },
    { field: 'parentRefs', title: '父引用', width: 200 },
    { field: 'rules', title: '规则数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  udproutes: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'parentRefs', title: '父引用', width: 200 },
    { field: 'rules', title: '规则数', width: 100 },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  validatingadmissionpolicies: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  validatingadmissionpolicybindings: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  validatingwebhookconfigurations: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  volumeattachments: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  volumesnapshotclasses: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'createdAt', title: '创建时间', width: 100 },
  ],
  volumesnapshots: [
    { field: 'name', minWidth: 120, title: '名称' },
    { field: 'namespace', title: '名称空间', width: 140 },
    { field: 'createdAt', title: '创建时间', width: 100 },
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
/** 时间差 ⇒ 原版同款相对文案（20 天前 / 3 小时前 / 刚刚）。 */
/** Pod / Job 的状态文案（原版：Running / 已完成 / 失败 / 运行中）。 */
function jobOrPodPhase(obj: any, status: any): string {
  const kind = obj?.kind ?? '';
  if (kind === 'Job') {
    const conds = status.conditions ?? [];
    if (conds.some((c: any) => c?.type === 'Complete')) return '已完成';
    if (conds.some((c: any) => c?.type === 'Failed')) return '失败';
    return '运行中';
  }
  if (kind === 'CronJob') return obj?.spec?.suspend ? '已暂停' : '运行中';
  if (kind === 'Node') {
    const ready = (status.conditions ?? []).find(
      (c: any) => c?.type === 'Ready',
    );
    return ready?.status === 'True' ? '就绪' : '未就绪';
  }
  return status.phase ?? '';
}

/** HPA / CRD 等状态列（原版文案）。 */
function statusTextOf(obj: any, status: any, spec: any): string {
  const kind = obj?.kind ?? '';
  if (kind === 'HorizontalPodAutoscaler') {
    const cur = Number(status.currentReplicas ?? 0);
    const min = Number(spec.minReplicas ?? 1);
    const max = Number(spec.maxReplicas ?? 0);
    if (max && cur >= max) return '已到上限';
    if (cur <= min) return '已缩到下限';
    return '正常';
  }
  if (kind === 'Node') {
    const ready = (status.conditions ?? []).find(
      (c: any) => c?.type === 'Ready',
    );
    return ready?.status === 'True' ? '就绪' : '未就绪';
  }
  const cond = (status.conditions ?? []).find((c: any) => c?.type === 'Ready');
  if (cond) return cond.status === 'True' ? '就绪' : '未就绪';
  return status.phase ?? '';
}

/** Job 时长（startTime → completionTime）。 */
function jobDuration(status: any): string {
  const s = Date.parse(status.startTime ?? '');
  const e = Date.parse(status.completionTime ?? '');
  if (!Number.isFinite(s)) return '';
  const end = Number.isFinite(e) ? e : Date.now();
  const sec = Math.max(0, Math.round((end - s) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  return `${m}m${sec % 60}s`;
}

/**
 * 状态列的语义色 —— 对齐原版 `KbStatusPill` 的 `tone` 取值
 * （CSS 只有 success / warning / danger / info / neutral 五档）。
 *
 * ⚠️ 原版的映射表在 minified 里没直接给出，这里按 K8s phase 的语义归类；
 *    20 环境实测的 pods 全是 `Running` ⇒ 原版渲染 `kb-status-pill--success`，
 *    本函数对 Running/Succeeded 同样给 success（实测项已对齐）。
 */
function phaseToneOf(phase: string): string {
  const p = String(phase ?? '');
  if (!p) return 'neutral';
  if (
    ['Running', 'Succeeded', 'Active', 'Bound', 'Available', 'True'].includes(p)
  ) {
    return 'success';
  }
  if (
    [
      'Pending',
      'ContainerCreating',
      'Terminating',
      'Progressing',
      'ContainerWaiting',
      'Unknown',
    ].includes(p)
  ) {
    return 'warning';
  }
  if (['Failed', 'Error', 'CrashLoopBackOff'].includes(p)) return 'danger';
  return 'info';
}

export function relativeTime(ts: string): string {
  if (!ts) return '';
  const t = Date.parse(ts);
  if (!Number.isFinite(t)) return ts;
  const diff = Math.max(0, Date.now() - t);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`;
  if (diff < 365 * day) return `${Math.floor(diff / (30 * day))} 个月前`;
  return `${Math.floor(diff / (365 * day))} 年前`;
}

/** base64 数据长度（解码后字节数）。 */
function b64Bytes(v: unknown): number {
  if (typeof v !== 'string') return 0;
  // 注：嵌套三元写不成 —— oxfmt 会抹掉括号，而 eslint 的 unicorn/no-nested-ternary
  // 又要求括号 ⇒ 两个工具互相打架，只能改写成分支。
  let pad = 0;
  if (v.endsWith('==')) pad = 2;
  else if (v.endsWith('=')) pad = 1;
  return Math.max(0, Math.floor((v.length * 3) / 4) - pad);
}

function humanSize(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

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
    autoMountToken:
      spec.automountServiceAccountToken === false ? '' : '自动挂载',
    bindingMode: spec.volumeBindingMode ?? '',
    capacity: spec.capacity?.storage ?? status.capacity?.storage ?? '',
    cluster: obj?.cluster || clusterName,
    clusterName: obj?.cluster || clusterName,
    clusterIP: spec.clusterIP ?? '',
    controller: spec.controller ?? '',
    controllerName: spec.controllerName ?? '',
    aliveText: obj?.aliveType === 'dead' ? '已删除' : '存活',
    count: obj?.count ?? '',
    createdAt: relativeTime(meta.creationTimestamp ?? ''),
    createdAtRaw: meta.creationTimestamp ?? '',
    currentHealthy: status.currentHealthy ?? '',
    currentReplicas: status.currentReplicas ?? '',
    dataCount: Object.keys(obj?.data ?? {}).length,
    deletionPolicy: spec.deletionPolicy ?? '',
    description: spec.description ?? '',
    desiredHealthy: status.desiredHealthy ?? '',
    driver: spec.driver ?? '',
    duration: jobDuration(status),
    endpointCount: arrLen(obj?.endpoints),
    expireTime: obj?.deleteTime ? relativeTime(obj.deleteTime) : '--',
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
    leaseDuration: spec.leaseDurationSeconds ?? '',
    hostnames: (obj?.hostnames ?? []).join(', '),
    /**
     * 内部 IP —— 只取 InternalIP。
     *
     * ⚠️ 这里曾经是「把所有 status.addresses 的 address 用空串 join」⇒ 节点同时有
     *    `InternalIP=10.60.226.43` 与 `Hostname=ubuntu-2404-k3s-master01` 时，
     *    渲染成 `10.60.226.43ubuntu-2404-k3s-master01`（2026-12-07 在 43 上实测到）。
     *    原版该列只显示 InternalIP 一个地址 ⇒ 直接用它，别再拼接。
     */
    internalIP,
    involvedObject: [involved.kind, involved.name].filter(Boolean).join(' / '),
    isDefault:
      meta.annotations?.['ingressclass.kubernetes.io/is-default-class'] ===
      'true'
        ? '是'
        : '',
    kubeletVersion: status.nodeInfo?.kubeletVersion ?? '',
    labels: kvText(labels),
    lastScheduleTime: relativeTime(status.lastScheduleTime ?? ''),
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
    phase: jobOrPodPhase(obj, status),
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
    ruleCount: arrLen(obj?.rules ?? spec.rules),
    schedule: spec.schedule ?? '',
    scope: spec.scope ?? '',
    renewTime: status.renewTime ? relativeTime(status.renewTime) : '',
    secretCount: arrLen(obj?.secrets),
    serviceType: spec.type ?? '',
    sourceVolumeName: spec.source?.persistentVolumeClaimName ?? '',
    storageCapacity: spec.capacity?.storage ?? '',
    storageClass: spec.storageClassName ?? '',
    subjects: (spec.subjects ?? [])
      .map((s: any) => `${s?.kind ?? ''}/${s?.name ?? ''}`)
      .join(', '),
    succeeded:
      status.succeeded === undefined
        ? ''
        : `${String(status.succeeded)}/${String(spec.completions ?? 1)}`,
    suspend: yesNo(spec.suspend),
    targetRef: spec.scaleTargetRef
      ? `${spec.scaleTargetRef.kind}/${spec.scaleTargetRef.name}`
      : '',
    type: obj?.type ?? spec.type ?? '',
    unschedulable: spec.unschedulable ? '不可调度' : '可调度',
    validationActions: (spec.validationActions ?? []).join(', '),
    value: spec.value ?? '',
    volumeName: spec.volumeName ?? '',
    volumeSnapshotClassName: spec.volumeSnapshotClassName ?? '',
    volumeType,
    webhookCount: arrLen(obj?.webhooks),
    // ── 原版表头所需的派生字段（2026-12-05 逐页对拍补齐） ──
    immutable: spec.immutable === true ? '是' : '否',
    binaryCount: Object.keys(obj?.binaryData ?? {}).length,
    sizeText: humanSize(
      Object.values(obj?.data ?? {}).reduce(
        (n: number, v) => n + b64Bytes(v),
        0,
      ) +
        Object.values(obj?.binaryData ?? {}).reduce(
          (n: number, v) => n + b64Bytes(v),
          0,
        ),
    ),
    subjectCount: arrLen(spec.subjects),
    roleScope: meta.namespace ? '命名空间' : '集群',
    kind: obj?.kind ?? '',
    statusText: statusTextOf(obj, status, spec),
    reference: spec.scaleTargetRef
      ? `${String(spec.scaleTargetRef.kind ?? '')} / ${String(
          spec.scaleTargetRef.name ?? '',
        )}`
      : '',
    replicasText: `${String(
      status.currentReplicas ?? status.replicas ?? 0,
    )} / ${String(
      spec.replicas ??
        (status.desiredReplicas === undefined ? '' : status.desiredReplicas),
    )}`,
    portsText: (spec.ports ?? [])
      .map(
        (p: any) => `${String(p?.port ?? '')}/${String(p?.protocol ?? 'TCP')}`,
      )
      .join(', '),
    addresses: [
      ...(status.addresses ?? []).map((a: any) => a?.value ?? a?.address ?? ''),
      ...(spec.addresses ?? []).map((a: any) => a?.value ?? ''),
      ...((status.loadBalancer?.ingress ?? []).map(
        (a: any) => a?.ip ?? a?.hostname ?? '',
      ) as string[]),
    ]
      .filter(Boolean)
      .join(', '),
    pathsText: arrLen(spec.rules)
      ? (spec.rules ?? [])
          .flatMap((r: any) => r?.http?.paths ?? [])
          .map((p: any) => {
            const svc = p?.backend?.service;
            return `${String(p?.path ?? '/')} → ${String(svc?.name ?? '')}`;
          })
          .join(', ')
      : '',
    ingressRules: arrLen(spec.ingress),
    egressRules: arrLen(spec.egress),
    /** 角色数组（模板里逐个渲染 el-tag；原版是徽章而不是逗号文本）。 */
    roleTags: Object.keys(labels)
      .filter((k) => k.startsWith('node-role.kubernetes.io/'))
      .map((k) => k.replace('node-role.kubernetes.io/', '')),
    rolesText: Object.keys(labels)
      .filter((k) => k.startsWith('node-role.kubernetes.io/'))
      .map((k) => k.replace('node-role.kubernetes.io/', ''))
      .join(', '),
    restarts: (status.containerStatuses ?? []).reduce(
      (n: number, c: any) => n + Number(c?.restartCount ?? 0),
      0,
    ),
    /**
     * 重启列文案 —— 原版实测 `15 (7 小时前)`（20 环境 pods 行）：
     * 次数 + **最近一次容器重启**的时间；次数为 0 时原版只显示 `0`（不带括号）。
     * 时间取各容器 `lastState.terminated.finishedAt` 的最大值。
     */
    restartsText: (() => {
      const cs = status.containerStatuses ?? [];
      const n = cs.reduce(
        (sum: number, c: any) => sum + Number(c?.restartCount ?? 0),
        0,
      );
      if (n <= 0) return '0';
      let latest = '';
      for (const c of cs) {
        const t = c?.lastState?.terminated?.finishedAt ?? '';
        if (t && (!latest || Date.parse(t) > Date.parse(latest))) latest = t;
      }
      return latest ? `${n} (${relativeTime(latest)})` : String(n);
    })(),
    /** 状态列语义色（原版 KbStatusPill 的 tone；Running → success）。 */
    phaseTone: phaseToneOf(jobOrPodPhase(obj, status)),
    readyText: `${arrLen(status.containerStatuses)}/${arrLen([
      ...(spec.containers ?? []),
      ...(spec.initContainers ?? []),
    ])}`,
    secretRefs: (obj?.secrets ?? []).map((s: any) => s?.name ?? '').join(', '),
    imagePullSecrets: (spec.imagePullSecrets ?? [])
      .map((s: any) => s?.name ?? '')
      .join(', '),
    listenerCount: arrLen(spec.listeners),
    claimRef: spec.claimRef?.name ?? '',
    defaultClass:
      meta.annotations?.['storageclass.kubernetes.io/is-default-class'] ===
      'true'
        ? '是'
        : '',
    versions: (spec.versions ?? []).map((v: any) => v?.name ?? '').join(', '),
  };
}
