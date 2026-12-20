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
import { formatRelativeTime } from '#/utils/diagnostics-format';

import {
  crdStatusOf,
  hpaStatusOf,
  networkPolicyTypeOf,
  pvcPhaseOf,
  secretTypeOf,
} from './cellFormat';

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
  /**
   * 该列是否**参与 CSV 导出**（原版 `Ja` 的判据）。
   *
   * 原版规则（产物 `index-SI1CU9pZ.js` 的 `Ja(apiGroup, resource, tableData)`）：
   * 表格列只有当它的**取值路径在原始 K8s 对象上真实存在**时才能导出；
   * 取不到值的列进 `skipped` ⇒ 对话框提示「N 列仅界面展示，不会导出」。
   *   · 原版主表通用列的 prop 是 `metadata.name` / `metadata.namespace` /
   *     `metadata.labels` / `metadata.annotations` / `creationTimestamp` 等**真实路径**
   *     ⇒ 可导出（名称 / 集群 / 名称空间 / 创建时间 …）；
   *   · 而 configmaps 的「不可修改 / 数据条目 / 二进制 / 大小」在原版 prop 是
   *     `data.immutable` / `data.data` / `data.binaryData` —— **对象上没有这条路径**
   *     ⇒ 取不到值 ⇒ skipped（界面展示但不导出）。
   *
   * 复刻的行对象是 `toRow()` 的产物（已把派生值算好）⇒ 复刻无法靠「取不到值」判定，
   * 改为**按列显式标注** `exportable`（默认 true）。
   * 标成 false = 该列在原版也是取不到值的（派生列）⇒ 归入 skipped。
   */
  exportable?: boolean;
  /**
   * 该列在**原始 K8s 对象**上的取值路径（原版 ProTable 列的 `prop`）。
   *
   * 原版前端拼 CSV（`$t`）用 `Ha(row, prop)` 按路径取**原始值**：
   *   · 原版行对象是 `{data: <K8s obj>}`，列 prop 形如 `data.metadata.name` /
   *     `data.metadata.creationTimestamp` / `data.spec.type`；
   *   · 所以原版 CSV 里的「创建时间」是 **ISO 串**（`2026-11-12T16:29:47Z`），
   *     **不是**表格上显示的相对时间（`10 天前`）——两者不可混用。
   *
   * 复刻的行对象是 `toRow()` 产物（扁平 + 派生），原始对象在 `__raw` 上
   * ⇒ 这里给可导出列标注原始路径（相对 `__raw`，即去掉原版 prop 的 `data.` 前缀）。
   * 不写 = 用字段名本身作路径（多数列的原始字段名与展示字段名一致）。
   */
  rawPath?: string;
  /**
   * 可选列（原版 `isShow:false` + 列宽预算自适应）。
   *
   * 原版每个 K8s 资源页都有「自适应列」：资源专属列默认不显示，运行时按
   * 表格内容宽决定是否显示（见 columnBudget.ts）。复刻此前没有这套判定，
   * 于是原版 1920 宽下出现的列（镜像 / 策略 / 操作范围）复刻恒不出现。
   */
  optional?: boolean;
}

/** 默认列（未登记的资源类型）。 */
export const DEFAULT_COLUMNS: ResourceColumn[] = [
  { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
  {
    field: 'namespace',
    rawPath: 'metadata.namespace',
    title: '名称空间',
    width: 140,
  },
  {
    field: 'createdAt',
    rawPath: 'metadata.creationTimestamp',
    title: '创建时间',
    width: 100,
  },
];

/** 各资源类型的列定义（与后端 menu-k8s.yaml 的 56 类资源一一对应）。 */
export const RESOURCE_COLUMNS: Record<string, ResourceColumn[]> = {
  clusterrolebindings: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    { field: 'roleRef', exportable: false, title: '绑定角色', width: 220 },
    { field: 'subjectCount', exportable: false, title: '主体数', width: 100 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  clusterroles: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    { field: 'ruleCount', exportable: false, title: '规则数', width: 110 },
    { field: 'roleScope', exportable: false, title: '权限范围', width: 120 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  configmaps: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'immutable',
      exportable: false,
      slots: { default: 'immutableTag' },
      title: '不可修改',
      width: 100,
    },
    { field: 'dataCount', exportable: false, title: '数据条目', width: 120 },
    { field: 'binaryCount', exportable: false, title: '二进制', width: 100 },
    { field: 'sizeText', exportable: false, title: '大小', width: 120 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  cronjobs: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'phase', exportable: false, title: '状态', width: 120 },
    { field: 'schedule', exportable: false, title: '调度计划', width: 180 },
    { field: 'active', exportable: false, title: '活跃任务', width: 100 },
    {
      field: 'lastScheduleTime',
      exportable: false,
      title: '上次调度',
      width: 180,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  csidrivers: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  csinodes: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  csistoragecapacities: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  customresourcedefinitions: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'statusText',
      exportable: false,
      slots: { default: 'crdStatusTag' },
      title: '状态',
      width: 120,
    },
    { field: 'group', rawPath: 'spec.group', title: 'API 组', width: 220 },
    { field: 'kind', exportable: false, title: 'Kind', width: 200 },
    {
      field: 'scope',
      exportable: false,
      slots: { default: 'crdScopeTag' },
      title: '作用范围',
      width: 120,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  daemonsets: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'ready',
      exportable: false,
      slots: { default: 'ready' },
      title: '就绪',
      width: 100,
    },
    // 原版自适应可选列（列宽取自原版 daemonsets 页 chunk index-Q50WvkOb.js）。
    {
      field: 'image',
      exportable: false,
      minWidth: 220,
      optional: true,
      slots: { default: 'imageTag' },
      title: '镜像',
    },
    {
      field: 'strategy',
      exportable: false,
      minWidth: 110,
      optional: true,
      slots: { default: 'strategyTag' },
      title: '策略',
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  deployments: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'ready',
      exportable: false,
      slots: { default: 'ready' },
      title: '就绪',
      width: 100,
    },
    // 原版自适应可选列（默认不显示，按列宽预算显示；见 columnBudget.ts）。
    // 列宽与顺序逐字取自原版 deployments 页 chunk（index-CK330gch.js）。
    {
      field: 'image',
      exportable: false,
      optional: true,
      slots: { default: 'imageTag' },
      title: '镜像',
      width: 240,
    },
    {
      field: 'strategy',
      exportable: false,
      optional: true,
      slots: { default: 'strategyTag' },
      title: '策略',
      width: 120,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  endpointslices: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  events: [
    { field: 'name', rawPath: 'metadata.name', title: '名称', width: 220 },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'type', exportable: false, title: '类型', width: 110 },
    {
      field: 'involvedObject',
      exportable: false,
      slots: { default: 'involvedObject' },
      title: '关联对象',
      width: 200,
    },
    { field: 'reason', rawPath: 'reason', title: '原因', width: 160 },
    { field: 'count', rawPath: 'count', title: '次数', width: 90 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
    { field: 'aliveText', exportable: false, title: '存活状态', width: 120 },
    { field: 'expireTime', exportable: false, title: '失效时间', width: 180 },
  ],
  flowschemas: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  gatewayclasses: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'controllerName',
      rawPath: 'spec.controller',
      title: '控制器',
      width: 220,
    },
    { field: 'description', rawPath: 'description', title: '描述', width: 240 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  gateways: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'gatewayClassName',
      exportable: false,
      title: '网关类',
      width: 200,
    },
    { field: 'listenerCount', exportable: false, title: '监听器', width: 120 },
    { field: 'addresses', exportable: false, title: '地址', width: 220 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  grpcroutes: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'hostnames', exportable: false, title: '主机名', width: 200 },
    { field: 'parentRefs', exportable: false, title: '父引用', width: 200 },
    { field: 'rules', exportable: false, title: '规则数', width: 100 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  horizontalpodautoscalers: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'statusText',
      exportable: false,
      slots: { default: 'hpaStatusTag' },
      title: '状态',
      width: 120,
    },
    { field: 'reference', exportable: false, title: 'Reference', width: 200 },
    {
      field: 'replicasText',
      exportable: false,
      slots: { default: 'hpaReplicasTag' },
      title: '副本',
      width: 110,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  httproutes: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'hostnames', exportable: false, title: '主机名', width: 200 },
    { field: 'parentRefs', exportable: false, title: '父引用', width: 200 },
    { field: 'rules', exportable: false, title: '规则数', width: 100 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  ingressclasses: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    { field: 'isDefault', exportable: false, title: '默认类', width: 120 },
    {
      field: 'controller',
      rawPath: 'spec.controller',
      title: '控制器',
      width: 220,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  ingresses: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'addresses', exportable: false, title: '入口地址', width: 200 },
    { field: 'pathsText', exportable: false, title: '路径 → 后端', width: 260 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  jobs: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'phase', exportable: false, title: '状态', width: 120 },
    { field: 'succeeded', exportable: false, title: '完成', width: 100 },
    { field: 'duration', exportable: false, title: '时长', width: 120 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  leases: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    // 列头逐字对齐活体原版（2026-12-07 全量对拍实测：原版带空格/括号，复刻此前是驼峰无空格）
    {
      field: 'holderIdentity',
      rawPath: 'spec.holderIdentity',
      title: 'Holder Identity',
      width: 220,
    },
    {
      field: 'leaseDuration',
      rawPath: 'spec.leaseDurationSeconds',
      title: 'Lease Duration (s)',
      width: 150,
    },
    { field: 'renewTime', exportable: false, title: 'Renew Time', width: 200 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  limitranges: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  mutatingwebhookconfigurations: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  namespaces: [
    { field: 'name', rawPath: 'metadata.name', title: '名称', width: 120 },
    { field: 'phase', exportable: false, title: '状态', width: 110 },
    { field: 'labels', exportable: false, title: '标签', width: 200 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  networkpolicies: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'policyTypes',
      exportable: false,
      slots: { default: 'policyTypeTag' },
      title: '策略类型',
      width: 160,
    },
    {
      field: 'podSelector',
      exportable: false,
      title: '容器组选择器',
      width: 200,
    },
    { field: 'ingressRules', exportable: false, title: '入站规则', width: 110 },
    { field: 'egressRules', exportable: false, title: '出站规则', width: 110 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  nodes: [
    { field: 'name', rawPath: 'metadata.name', title: '名称', width: 120 },
    // 角色：原版每个 node-role 渲染成一个 el-tag 徽章（不是逗号拼接的纯文本）
    {
      field: 'roleTags',
      exportable: false,
      slots: { default: 'roleTags' },
      title: '角色',
      width: 99,
    },
    { field: 'phase', exportable: false, title: '状态', width: 106 },
    { field: 'unschedulable', exportable: false, title: '调度', width: 99 },
    { field: 'kubeletVersion', exportable: false, title: '版本', width: 100 },
    {
      field: 'internalIP',
      exportable: false,
      slots: { default: 'internalIpTag' },
      title: '内部 IP',
      width: 120,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  persistentvolumeclaims: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'phase',
      exportable: false,
      slots: { default: 'phaseTag' },
      title: '状态',
      width: 120,
    },
    {
      field: 'storageClass',
      rawPath: 'spec.storageClassName',
      title: '存储类',
      width: 160,
    },
    {
      field: 'capacity',
      exportable: false,
      slots: { default: 'pvcStorage' },
      title: '容量',
      width: 120,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  persistentvolumes: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    { field: 'phase', exportable: false, title: '状态', width: 120 },
    { field: 'capacity', exportable: false, title: '容量', width: 120 },
    {
      field: 'storageClass',
      rawPath: 'spec.storageClassName',
      title: '存储类',
      width: 160,
    },
    { field: 'claimRef', exportable: false, title: '绑定到 PVC', width: 200 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  poddisruptionbudgets: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  // 列宽取自 20 环境原版实测（1600 视口，2026-12-09）：
  //   勾选 56 / 展开 48 / 名称 120（**弹性列，min 120**）/ 集群 120 / 名称空间 140 /
  //   就绪 90 / 状态 100 / 重启 110 / 创建时间 100 / 操作 202（内容自适应，见 index.vue）
  pods: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'ready',
      exportable: false,
      slots: { default: 'ready' },
      title: '就绪',
      width: 90,
    },
    {
      field: 'phase',
      exportable: false,
      slots: { default: 'phasePill' },
      title: '状态',
      width: 100,
    },
    {
      field: 'restarts',
      exportable: false,
      slots: { default: 'restartCell' },
      title: '重启',
      width: 110,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  podschedulingreadiness: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  priorityclasses: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  prioritylevelconfigurations: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  referencegrants: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'from', exportable: false, title: '来源', width: 200 },
    { field: 'to', exportable: false, title: '目标', width: 200 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  replicasets: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'ready',
      exportable: false,
      slots: { default: 'ready' },
      title: '就绪',
      width: 100,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  resourceclaims: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  resourceclaimtemplates: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  resourcequotas: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  resourceslices: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  rolebindings: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'roleRef', exportable: false, title: '绑定角色', width: 220 },
    { field: 'subjectCount', exportable: false, title: '主体数', width: 100 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  roles: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'ruleCount', exportable: false, title: '规则数', width: 110 },
    { field: 'roleScope', exportable: false, title: '权限范围', width: 120 },
    // 原版自适应可选列「操作范围」（原版 rbac roles 页 chunk index-D1ObGq7I.js）。
    {
      field: 'verbScope',
      exportable: false,
      minWidth: 160,
      optional: true,
      slots: { default: 'verbScope' },
      title: '操作范围',
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  runtimeclasses: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  secrets: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'type',
      exportable: false,
      slots: { default: 'secretTypeTag' },
      title: '类型',
      width: 160,
    },
    {
      field: 'immutable',
      exportable: false,
      slots: { default: 'immutableTag' },
      title: '不可修改',
      width: 100,
    },
    { field: 'dataCount', exportable: false, title: '数据条目', width: 120 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  serviceaccounts: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'secretRefs',
      exportable: false,
      slots: { default: 'countCell' },
      title: '引用的 Secret',
      width: 200,
    },
    {
      field: 'imagePullSecrets',
      exportable: false,
      slots: { default: 'countCell' },
      title: '镜像拉取 Secret',
      width: 180,
    },
    {
      field: 'autoMountToken',
      exportable: false,
      title: '自动挂载 Token',
      width: 160,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  services: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'serviceType', rawPath: 'spec.type', title: '类型', width: 110 },
    {
      field: 'clusterIP',
      rawPath: 'spec.clusterIP',
      title: '集群IP',
      width: 160,
    },
    { field: 'portsText', exportable: false, title: '端口', width: 180 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  statefulsets: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'ready',
      exportable: false,
      slots: { default: 'ready' },
      title: '就绪',
      width: 100,
    },
    // 原版自适应可选列（列宽取自原版 statefulsets 页 chunk index-D_HRd2ks.js）。
    {
      field: 'image',
      exportable: false,
      minWidth: 220,
      optional: true,
      slots: { default: 'imageTag' },
      title: '镜像',
    },
    {
      field: 'strategy',
      exportable: false,
      minWidth: 110,
      optional: true,
      slots: { default: 'strategyTag' },
      title: '策略',
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  storageclasses: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'defaultClass',
      exportable: false,
      title: '默认存储类',
      width: 120,
    },
    { field: 'provisioner', exportable: false, title: '制备器', width: 200 },
    {
      field: 'reclaimPolicy',
      rawPath: 'spec.reclaimPolicy',
      title: '回收策略',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  tcproutes: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'parentRefs', exportable: false, title: '父引用', width: 200 },
    { field: 'rules', exportable: false, title: '规则数', width: 100 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  tlsroutes: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'hostnames', exportable: false, title: '主机名', width: 200 },
    { field: 'parentRefs', exportable: false, title: '父引用', width: 200 },
    { field: 'rules', exportable: false, title: '规则数', width: 100 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  udproutes: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    { field: 'parentRefs', exportable: false, title: '父引用', width: 200 },
    { field: 'rules', exportable: false, title: '规则数', width: 100 },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  validatingadmissionpolicies: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  validatingadmissionpolicybindings: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  validatingwebhookconfigurations: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  volumeattachments: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  volumesnapshotclasses: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
  ],
  volumesnapshots: [
    { field: 'name', rawPath: 'metadata.name', minWidth: 120, title: '名称' },
    {
      field: 'namespace',
      rawPath: 'metadata.namespace',
      title: '名称空间',
      width: 140,
    },
    {
      field: 'createdAt',
      rawPath: 'metadata.creationTimestamp',
      title: '创建时间',
      width: 100,
    },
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
  const group = apiVersion.includes('/') ? apiVersion.split('/', 1)[0] : '';
  const version = apiVersion.includes('/')
    ? apiVersion.split('/', 2)[1]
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

/**
 * PVC / PV 的 phase 中文。
 *
 * 规格来源：原版产物 PvcExpandedRow-Be366X6o.js 与 PvExpandedRow-CPbWVn4U.js 的 zh 字典
 * （phasePending「等待中」/ phaseBound「已绑定」/ phaseLost「已丢失」；
 *  PV 侧 phaseAvailable「可用」/ phaseReleased「已释放」/ phaseFailed「失败」/ phaseReserved「已保留」）。
 * 20 环境活体原版实测（2026-12-10）：PVC 状态列渲染 el-tag「已绑定」。
 */
const PVC_PHASE_TEXT: Record<string, string> = {
  Bound: '已绑定',
  Lost: '已丢失',
  Pending: '等待中',
};
const PV_PHASE_TEXT: Record<string, string> = {
  Available: '可用',
  Bound: '已绑定',
  Failed: '失败',
  Released: '已释放',
  Reserved: '已保留',
};

/**
 * 标签/选择器文本：原版用「 · 」分隔（活体实测「a · b」），不是逗号。
 */
function kvDotText(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  return Object.entries(value as Record<string, unknown>)
    .map(([k, v]) => `${k}=${v}`)
    .join(' · ');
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

/**
 * phase 中文化：**只针对 PVC / PV**（原版这两类用中文 phase）。
 *
 * 其余资源（Pod/Job/…）保持原样 —— 原版那些列本来就是英文 phase（实测 Running 两侧一致）。
 */
function phaseTextOf(obj: any, status: any): string {
  const raw = jobOrPodPhase(obj, status);
  const kind = obj?.kind ?? '';
  if (kind === 'PersistentVolumeClaim') {
    return PVC_PHASE_TEXT[raw] ?? raw;
  }
  if (kind === 'PersistentVolume') {
    return PV_PHASE_TEXT[raw] ?? raw;
  }
  return raw;
}

/**
 * Role 的「权限范围」：规则里出现过的资源去重 + 按字典序排序，最多列 3 个，
 * 其余记「+N」（原版实测：7 个资源 ⇒ 「applications, applicationsets, appprojects +4」）。
 */
function roleScopeText(obj: any): string {
  const rules = obj?.rules ?? [];
  const resources = new Set<string>();
  for (const r of rules) {
    for (const res of r?.resources ?? []) {
      if (res) resources.add(String(res));
    }
  }
  const sorted = [...resources].toSorted((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  if (sorted.length === 0) return '';
  const head = sorted.slice(0, 3).join(', ');
  const rest = sorted.length - 3;
  return rest > 0 ? `${head} +${rest}` : head;
}

/**
 * Role 的「操作范围」列 —— 规则里出现过的 verb 去重 + 按字典序排序，最多列 3 个，
 * 其余记「+N」。
 *
 * 原版实测（2026-12-13 活体）：「get, list, watch +4」。
 * 取证：原版 rbac roles 页 chunk（index-D1ObGq7I.js）的 verbScope 渲染。
 */
function roleVerbScopeText(obj: any): string {
  const rules = obj?.rules ?? [];
  const verbs = new Set<string>();
  for (const r of rules) {
    for (const v of r?.verbs ?? []) {
      if (v) verbs.add(String(v));
    }
  }
  const sorted = [...verbs].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sorted.length === 0) return '';
  const head = sorted.slice(0, 3).join(', ');
  const rest = sorted.length - 3;
  return rest > 0 ? `${head} +${rest}` : head;
}

/**
 * 工作负载的「镜像」列 —— 原版渲染**第一个容器**的镜像；多容器时右侧再加「+N」。
 *
 * 取证：原版 deployments 页 chunk（index-CK330gch.js）的 image 渲染 ——
 * 取 containers[0] 放进 el-tag（type=info / effect=plain），
 * 容器数 > 1 时追加 multiImageMore（zh 文案「+{count}」）。
 */
function workloadImageText(obj: any): string {
  const containers = obj?.spec?.template?.spec?.containers ?? [];
  return String(containers[0]?.image ?? '');
}

/** 工作负载镜像列右侧的「+N」（容器数 − 1；≤1 时无）。 */
function workloadImageMore(obj: any): number {
  const containers = obj?.spec?.template?.spec?.containers ?? [];
  const rest = containers.length - 1;
  return Math.max(rest, 0);
}

/**
 * 工作负载的「策略」列 —— 原版**两类资源文案不同**：
 *   - Deployment  ：spec.strategy.type ⇒ Recreate=删除重建 / RollingUpdate=滚动更新
 *   - StatefulSet ：spec.updateStrategy.type ⇒ RollingUpdate=滚动更新 / OnDelete=删除更新
 *   - DaemonSet   ：同 StatefulSet（spec.updateStrategy.type）
 *
 * 取证：原版 deployments（index-CK330gch.js）、statefulsets（index-D_HRd2ks.js）、
 * daemonsets（index-Q50WvkOb.js）三个 chunk 的策略渲染函数 + 其 zh 字典
 * （strategyRecreate=删除重建 / strategyRolling=滚动更新 /
 *   strategyRollingUpdate=滚动更新 / strategyOnDelete=删除更新）。
 */
function workloadStrategyText(obj: any): string {
  const kind = obj?.kind ?? '';
  const spec = obj?.spec ?? {};
  if (kind === 'Deployment') {
    const type = String(spec.strategy?.type ?? '');
    if (type === 'Recreate') return '删除重建';
    if (type === 'RollingUpdate') return '滚动更新';
    return '';
  }
  const type = String(spec.updateStrategy?.type ?? '');
  if (type === 'RollingUpdate') return '滚动更新';
  if (type === 'OnDelete') return '删除更新';
  return '';
}

/**
 * Ingress 的「路径 → 后端」：原版最多列 3 条，多的记「还有 N 条」。
 * 活体实测：/ → pigeonbox-frontend:http
 */
function ingressPathsText(spec: any): string {
  const paths = (spec?.rules ?? []).flatMap((r: any) => r?.http?.paths ?? []);
  if (paths.length === 0) return '';
  const texts = paths.map((p: any) => {
    const svc = p?.backend?.service;
    const port = svc?.port?.name ?? svc?.port?.number ?? '';
    // 注意：这里不要在模板串里再嵌模板串（oxc/tsc 解析器会判 "Unterminated string"），
    // 先把端口后缀拼好再插值。
    // 端口后缀先算好再插值：模板串里再嵌模板串会让 oxc/tsc 解析器报
    // 「Unterminated string」，所以这里只做一次插值。
    const portText = port === '' ? '' : `:${String(port)}`;
    return `${String(p?.path ?? '/')} → ${String(svc?.name ?? '')}${portText}`;
  });
  const head = texts.slice(0, 3);
  const rest = texts.length - head.length;
  return rest > 0 ? `${head.join(' ')} 还有 ${rest} 条` : head.join(' ');
}

/**
 * 「就绪」文案：Pod 用容器口径，工作负载用副本口径（活体原版实测：
 * Deployment nfs-subdir-external-provisioner → 「0/1」，DaemonSet kube-vip-ds → 「3/3」）。
 */
function readyTextOf(obj: any, status: any, spec: any): string {
  const kind = obj?.kind ?? '';
  if (kind === 'DaemonSet') {
    return `${String(status.numberReady ?? 0)}/${String(
      status.desiredNumberScheduled ?? 0,
    )}`;
  }
  if (['Deployment', 'ReplicaSet', 'StatefulSet'].includes(kind)) {
    return `${String(status.readyReplicas ?? 0)}/${String(spec.replicas ?? 0)}`;
  }
  // Pod 就绪：**按 spec.containers 逐个看 ready**，分母也是 spec.containers。
  // ⚠️ 此前用 containerStatuses.length 当分子 ⇒ 注入的 sidecar 会被算进去，
  //    且已 Succeeded 的 Pod 仍显示「1/1」；原版是「0/1」（容器不再 ready）。
  const specContainers = spec.containers ?? [];
  const statuses = status.containerStatuses ?? [];
  const readyCount = specContainers.filter(
    (c: any) =>
      statuses.find((cs: any) => cs?.name === c?.name)?.ready === true,
  ).length;
  const total = specContainers.length || statuses.length;
  return `${readyCount}/${total}`;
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

  if (kind === 'CustomResourceDefinition') {
    // 原版：Established 条件为 True ⇒ 「已建立」，否则「未建立」。
    const est = (status.conditions ?? []).find(
      (c: any) => c?.type === 'Established',
    );
    return est?.status === 'True' ? '已建立' : '未建立';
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
  const p = phase ?? '';
  if (!p) return 'neutral';
  if (
    ['Active', 'Available', 'Bound', 'Running', 'Succeeded', 'True'].includes(p)
  ) {
    return 'success';
  }
  if (
    [
      'ContainerCreating',
      'ContainerWaiting',
      'Pending',
      'Progressing',
      'Terminating',
      'Unknown',
    ].includes(p)
  ) {
    return 'warning';
  }
  if (['CrashLoopBackOff', 'Error', 'Failed'].includes(p)) return 'danger';
  return 'info';
}

/**
 * 相对时间：**必须走原版同口径的 dayjs fromNow（zh-cn）**。
 *
 * 这里此前是手写阈值（30 天/月、365 天/年、全部向下取整）⇒ 与原版系统性差一档：
 *    20 环境实测（2026-12-10）：节点创建于 2026-09-12（88 天），
 *    原版 v4.3.7.1 显示「3 个月前」，复刻显示「2 个月前」。
 *    原版用 dayjs fromNow（月按 30.44 天取整），手算一律对不齐。
 *    统一到 #/utils/diagnostics-format 的 formatRelativeTime（与诊断页同一实现）。
 */
export function relativeTime(ts: string): string {
  return formatRelativeTime(ts);
}

/**
 * ConfigMap 体积（原版 ConfigMapExpandedRow chunk 逐字函数 `T`）：
 *   · < 1024 ⇒ `N B`；
 *   · 否则逐级除 1024（KB/MB/GB/TB）；
 *   · 数值 >= 10 取 0 位小数、否则 1 位小数。
 * 例：3983 B ⇒ `3.9 KB`；10240 B ⇒ `10 KB`。
 */
function humanSizeOriginal(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[i]}`;
}

/** 原版 ConfigMap 行「大小」字节数：仅 data 各值 UTF-8 字节数之和（不含 binaryData）。 */
function configMapDataBytes(data: Record<string, unknown>): number {
  const enc = new TextEncoder();
  let total = 0;
  for (const v of Object.values(data ?? {})) {
    total += enc.encode(String(v ?? '')).length;
  }
  return total;
}

export function toRow(obj: any, clusterName: string): Record<string, any> {
  const meta = obj?.metadata ?? {};
  const status = obj?.status ?? {};
  const spec = obj?.spec ?? {};
  const addresses = status.addresses ?? [];
  // 内部 IP：**所有** InternalIP 地址（活体原版实测：一个 span 一个地址，IPv4 + IPv6 都列，
  // Hostname 不列）。此前只取第一个 ⇒ 原版「10.10.10.32 + 2408:…」复刻只剩「10.10.10.32」。
  const internalIPs = addresses
    .filter((a: any) => a?.type === 'InternalIP')
    .map((a: any) => String(a?.address ?? ''))
    .filter(Boolean);
  const internalIP = internalIPs.join('');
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
    // 容量：PVC 列是「请求容量 → 实际容量」（活体原版：5Gi → 5Gi；PV 列仍是单值）。
    capacity:
      obj?.kind === 'PersistentVolumeClaim'
        ? `${String(spec.resources?.requests?.storage ?? '-')} → ${String(
            status.capacity?.storage ?? '-',
          )}`
        : (spec.capacity?.storage ?? status.capacity?.storage ?? ''),
    // PVC 容量的两段取值（页面插槽按原版的两段布局渲染）。
    capacityActual: String(status.capacity?.storage ?? ''),
    capacityRequest: String(spec.resources?.requests?.storage ?? ''),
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
    // 原版节点内部 IP 是**每个地址一个 span**（活体实测 IPv4 与 IPv6 并排两段）。
    internalIPList: internalIPs,
    // 原版（产物 index-SEIesUJP.js）：关联对象列渲染成
    //   <el-tag size=small>{kind}</el-tag> + <el-link type=primary class=ml5>{name}</el-link>
    //   （两段紧邻，探针 innerText 读出来是「Podxxx」这种**无分隔符**拼接）
    // ⇒ 这里拆成 kind / name 两字段，由页面插槽渲染；involvedObject 保留拼接串
    //    供其它取值处使用。
    involvedKind: involved.kind ?? '',
    involvedName: involved.name ?? '',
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
    phase: phaseTextOf(obj, status),
    podInfoOnMount: yesNo(spec.podInfoOnMount),
    podIP: status.podIP ?? '',
    // 容器组选择器：原版用「 · 」分隔（活体实测「a · b」）。
    podSelector: kvDotText(spec.podSelector?.matchLabels),
    policyName: spec.policyName ?? '',
    // 策略类型：原版中文（活体实测 Egress → 「出站」；双向 → 「双向」）。
    policyTypes: networkPolicyTypeOf(obj).text,
    preemptionPolicy: spec.preemptionPolicy ?? '',
    priorityLevelConfiguration: spec.priorityLevelConfiguration?.name ?? '',
    provisioner: spec.provisioner ?? '',
    // 就绪数：DaemonSet 没有 spec.replicas ⇒ 用 status.numberReady /
    // desiredNumberScheduled（活体原版：kube-vip-ds → 「3/3」，复刻此前「0/0」）。
    readyReplicas:
      obj?.kind === 'DaemonSet'
        ? (status.numberReady ?? '')
        : (status.readyReplicas ?? ''),
    reason: obj?.reason ?? '',
    reclaimPolicy: spec.reclaimPolicy ?? '',
    replicas:
      obj?.kind === 'DaemonSet'
        ? (status.desiredNumberScheduled ?? '')
        : (spec.replicas ?? ''),
    // 绑定角色：原版是「Kind 名称」（活体实测「Role argocd-application-controller」）。
    // ⚠️ RoleBinding 的 roleRef 在**顶层**（不在 spec 里）⇒ 只读 spec 永远拿到空。
    roleRef:
      (obj?.roleRef ?? spec.roleRef)
        ? `${String((obj?.roleRef ?? spec.roleRef).kind ?? '')} ${String((obj?.roleRef ?? spec.roleRef).name ?? '')}`.trim()
        : '',
    ruleCount: arrLen(obj?.rules ?? spec.rules),
    schedule: spec.schedule ?? '',
    // 作用范围：CRD 用中文（活体原版：Cluster → 「集群级」，Namespaced → 「命名空间级」）。
    scope:
      obj?.kind === 'CustomResourceDefinition'
        ? spec.scope === 'Namespaced'
          ? '命名空间级'
          : '集群级'
        : (spec.scope ?? ''),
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
    // 不可修改列：原版是「可以修改 / 不可修改」（活体原版实测），不是「是 / 否」。
    immutable: spec.immutable === true ? '不可修改' : '可以修改',
    binaryCount: Object.keys(obj?.binaryData ?? {}).length,
    //
    // 大小口径对齐原版产物 ConfigMapExpandedRow chunk（`T(F(data))` 逐字）：
    //   · 字节数 = **data** 各值 `TextEncoder().encode()` 的 UTF-8 字节数之和（不含 binaryData）；
    //   · 单位按 1024 进制（KB/MB/GB/TB），>= 10 不保留小数、否则 1 位小数。
    //   实测 argocd-ssh-known-hosts-cm（3983 字节）原版显示 `3.9 KB`；
    //   复刻旧实现用 String.length + 十进制 1000 得 `4.0 KB`（差异）。
    sizeText: humanSizeOriginal(
      configMapDataBytes((obj?.data ?? {}) as Record<string, unknown>),
    ),
    // 主体数：RoleBinding 的 subjects 也在**顶层**（活体实测 argocd-application-controller = 1）。
    subjectCount: arrLen(obj?.subjects ?? spec.subjects),
    // 权限范围：原版列的是**规则里的资源**（去重 + 排序，最多 3 个，多的记「+N」），
    // 活体实测 argocd-application-controller →「applications, applicationsets, appprojects +4」。
    roleScope: roleScopeText(obj),
    // 原版自适应可选列的取值（2026-12-13 取证；列的显隐见 columnBudget.ts）。
    image: workloadImageText(obj),
    imageMore: workloadImageMore(obj),
    strategy: workloadStrategyText(obj),
    verbScope: roleVerbScopeText(obj),
    // Kind：CRD 行要的是**定制资源的 Kind**（spec.names.kind），不是 CRD 自己的 kind。
    kind: spec.names?.kind ?? obj?.kind ?? '',
    // 状态列：HPA / CRD 各自用原版的判定（见 cellFormat.ts），其余走通用口径。
    statusText:
      obj?.kind === 'HorizontalPodAutoscaler'
        ? hpaStatusOf(obj).text
        : obj?.kind === 'CustomResourceDefinition'
          ? crdStatusOf(obj).text
          : statusTextOf(obj, status, spec),
    reference: spec.scaleTargetRef
      ? `${String(spec.scaleTargetRef.kind ?? '')} / ${String(
          spec.scaleTargetRef.name ?? '',
        )}`
      : '',
    // HPA 副本列：原版是「当前 / 期望」标签（伸缩中=primary，否则=success）。
    replicasText: `${String(
      status.currentReplicas ?? status.replicas ?? 0,
    )} / ${String(
      spec.replicas ??
        (status.desiredReplicas === undefined ? '' : status.desiredReplicas),
    )}`,
    // 是否正在伸缩（原版：currentReplicas ≠ desiredReplicas 且条件不异常）。
    hpaScaling: (() => {
      const cur = status.currentReplicas;
      const des = status.desiredReplicas;
      if (cur === undefined || des === undefined || cur === des) {
        return false;
      }
      return hpaStatusOf(obj).tagType !== 'danger';
    })(),
    // 端口：原版是「端口→目标端口(或端口名)/协议」，NodePort 追加「 [节点端口]」。
    // 活体实测：8080→http/TCP、5432→5432/TCP [30543]、5556→5557/TCP 5558→5558/TCP。
    portsText: (() => {
      const ports = spec.ports ?? [];
      if (ports.length === 0) {
        return '-';
      }
      return ports
        .map((p: any) => {
          const target = p?.targetPort ?? p?.name ?? '';
          const base = `${String(p?.port ?? '')}→${String(target)}/${String(
            p?.protocol ?? 'TCP',
          )}`;
          return p?.nodePort ? `${base} [${String(p.nodePort)}]` : base;
        })
        .join(' ');
    })(),
    // 入口地址：原版没有值时显示「-」（活体实测：Ingress 无 LB 地址 ⇒ 「-」）。
    addresses:
      [
        ...(status.addresses ?? []).map(
          (a: any) => a?.value ?? a?.address ?? '',
        ),
        ...(spec.addresses ?? []).map((a: any) => a?.value ?? ''),
        ...((status.loadBalancer?.ingress ?? []).map(
          (a: any) => a?.ip ?? a?.hostname ?? '',
        ) as string[]),
      ]
        .filter(Boolean)
        .join(', ') || '-',
    // 路径 → 后端：原版是「路径 → 服务:端口名/端口」，最多列 3 条，多的记「还有 N 条」。
    // 活体实测：/ → pigeonbox-frontend:http
    pathsText: ingressPathsText(spec),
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
    //
    // 原版标签形态的取值（标签类型 + 文本），页面插槽据此渲染 el-tag：
    //   · PVC 状态：Bound → success 已绑定 / Pending → warning 等待中 / Lost → danger 已丢失
    //   · NetworkPolicy 策略类型：双向/入站（primary）/ 出站（warning）
    //   · CRD 状态：已建立(success)/终止中(warning)/未建立(danger)/无状态条件(info)
    //   · HPA 状态：按 conditions 判定（正常/已达副本上限/已缩到下限/状态待确认/异常/未知）
    //   · Secret 类型：已知类型深色标签，未知类型「typeUnknown」浅色标签 + 原始类型
    crdStatusTag: crdStatusOf(obj),
    hpaStatusTag: hpaStatusOf(obj),
    phaseTag: pvcPhaseOf(obj),
    policyTypeTag: networkPolicyTypeOf(obj),
    secretTypeCell: secretTypeOf(obj),
    // 就绪文案：**按工作负载类型分别取数**。
    //   · Pod：就绪容器数 / 容器总数；
    //   · Deployment/StatefulSet/ReplicaSet：status.readyReplicas / spec.replicas；
    //   · DaemonSet：status.numberReady / status.desiredNumberScheduled。
    // ⚠️ 此前一律用 Pod 的容器口径 ⇒ Deployment 显示「0/0」（原版是「0/1」）。
    readyText: readyTextOf(obj, status, spec),
    // 引用的 Secret / 镜像拉取 Secret：原版列的是**个数**（没有时显示 0），不是名字列表。
    secretRefs: String(arrLen(obj?.secrets)),
    imagePullSecrets: String(arrLen(spec.imagePullSecrets)),
    // HPA 的 conditions（状态标签的悬浮提示按原版逐条列条件）。
    hpaConditions: (obj?.status?.conditions ?? []).filter((c: any) => c?.type),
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
