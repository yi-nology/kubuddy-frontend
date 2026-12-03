/**
 * 首页文案常量（逐字取自原版 Kuboard v4.3.7.1 的 home 命名空间 i18n）。
 *
 * 原版首页走 vue-i18n（home 命名空间），取值见原版构建产物
 * assets/js/index-BKoGh5c-.js 的 `home:{...}`。
 *
 * ⚠️ vben 复刻版全站没有 vue-i18n 框架 ⇒ 首页文案集中在这里，
 *    保证「与原版逐字一致」这一条可核对。
 */
export const HOME_TEXT = {
  /** 欢迎语（原版 i18n 保留，首页组件不单独渲染）。 */
  welcome: '欢迎使用',

  // ===== 集群概览 =====
  clusterCards: '集群概览',
  clusterSummaryHealthy: (total: number) => `共 ${total} 个集群 · 全部健康`,
  clusterSummaryAbnormal: (total: number, count: number) =>
    `共 ${total} 个集群 · ${count} 个异常`,
  clusterIssues: (count: number) => `${count} 项同步异常`,
  clusterUsageCpu: 'CPU',
  clusterUsageMemory: '内存',
  importing: '导入中',
  importFailed: '导入失败',

  // ===== 当前集群概览（KPI） =====
  kpiTitle: '当前集群概览',
  kpiNodes: '节点',
  kpiPodsHint: (count: number) => `${count} 个容器组`,
  kpiCpu: 'CPU 使用率',
  kpiCpuHint: (used: string, total: string) => `${used} / ${total} 核`,
  kpiMemory: '内存使用率',
  kpiMemoryHint: (used: string, total: string) => `${used} / ${total} GiB`,
  kpiMetricsUnavailable: 'metrics-server 不可用',
  kpiNodeNoAccess: '无节点读取权限',
  kpiCapacityHint: (cores: string, memory: string) =>
    `容量 ${cores} 核 / ${memory} GiB`,
  kpiAbnormal: '异常工作负载',
  kpiAbnormalHint: (count: number) => `面板内 ${count} 个异常对象`,
  kpiEvents: '告警事件',
  kpiEventsHint: (count: number) => `最近 ${count} 条事件中的 Warning`,

  // ===== 资源用量 =====
  usageTitle: '资源用量',
  usageCpu: 'CPU',
  usageMemory: '内存',
  usageUnavailable: '不可用',
  usageUnavailableHint: 'metrics-server 未安装或无读取权限，此处不展示用量',
  usageSamples: (count: number) => `近 ${count} 次采样`,
  usageNotEnoughSamples: '—',
  usageWaitingSamples: '采样中，至少需要 2 个数据点才绘制趋势',

  // ===== 图表 / 列表 =====
  resourceCount: '资源对象计数',
  nodePodDistribution: '节点 Pod 分布',
  resourceCountDataset: '数量',
  resourceCountTooltip: (count: number) => `${count} 个对象`,
  nodePodDataset: '容器组',
  nodePodTooltip: (count: number) => `${count} 个容器组`,
  abnormalWorkloads: '异常工作负载',
  recentEvents: '最近事件',

  // ===== 空态 / 错误态 =====
  noAccessibleClusters: '暂无可访问的集群',
  noAccessibleClustersHint:
    '当前账号没有任何集群的访问权限。请联系管理员为你分配集群或命名空间权限。',
  clustersLoadFailed: '集群列表加载失败',
  clustersLoadFailedHint: (reason: string) =>
    `无法获取集群列表（${reason}）。这是接口请求故障，请稍后重试；若持续失败请检查后端服务与网络。`,
  dataMayBeStale: (reason: string) =>
    `集群列表刷新失败（${reason}），以下数据为上一次加载的结果，可能已过期。`,
  networkError: '网络异常',
  loadFailed: '该模块数据加载失败',
  noData: '暂无数据',
  noDataHint: '当前集群暂无缓存数据，可能尚未完成首次同步',
  noAbnormalWorkloads: '所有工作负载运行正常',
  noRecentEvents: '暂无最近事件',
  loading: '加载中...',
  retry: '重试',

  // ===== 集群状态 =====
  healthy: '健康',
  unhealthy: '异常',
  unknown: '未知',
  syncFailed: '同步失败',
  syncProcessing: '同步中',
  syncCreated: '已创建',
  syncSuccess: '同步成功',
  syncNone: '未启用',

  // ===== 集群问题面板 =====
  problemTitle: '集群问题',
  problemLastCheck: '最近检查',
  problemReason: '原因',
  problemCopyReason: '复制原因',
  problemSyncing: '集群正在导入 / 首次全量同步中',
  problemImportFailed: '集群导入失败，同步未完成',
  problemUnreachable: '集群不可用：无法访问 apiserver',
  problemUnknown: '集群状态未知：尚未完成体检或首次全量同步',
  problemReasonSyncing:
    '集群正在导入并执行首次全量同步，可能需要数分钟到数十分钟。',
  problemReasonImportFailed:
    '集群导入信息不可用或同步失败，请检查凭据与网络连通性后重启同步。',
  problemReasonUnreachable:
    '健康检查未能访问该集群的 apiserver，请检查网络、防火墙与凭据是否有效。',
  problemReasonUnknown:
    '该集群尚未上报健康状态，可能在等待首次同步或健康检查。',
  problemResourceTable: '同步异常的资源',
  problemResource: '资源',
  problemFullSync: '全量同步',
  problemIncrementalSync: '实时同步',
  problemObjectCount: '对象数',
  problemNoSyncTaskTitle: '未找到同步任务',
  problemNoSyncTask:
    '未找到该集群的任何同步任务：可能从未连通，或尚未开始 API 发现',
  restartSync: '重启同步',
  restartSyncSubmitted: '已提交重启同步请求',
  restartSyncDone: (count: number) =>
    `已重建 ${count} 个异常资源的同步任务，其余资源保持不变`,
  restartSyncNothingToDo: '当前没有需要重试的资源，全部缓存数据保持不变',
  viewCluster: '查看集群',

  // ===== 表格列 =====
  kind: '类型',
  name: '名称',
  namespace: '命名空间',
  reason: '原因',
  message: '消息',
  time: '时间',
  cronJobLastRunSucceeded: '最近一次调度成功',
  cronJobLastRunFailed: '有调度记录但无成功记录',
  onlyFirstN: (n: number) => `仅显示前 ${n} 条`,
} as const;

/** 集群健康状态取值（原版枚举：error / ready / unknown）。 */
export const HEALTH_STATUS = {
  error: 'error',
  ready: 'ready',
  unknown: 'unknown',
} as const;
