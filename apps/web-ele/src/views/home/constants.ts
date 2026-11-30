/**
 * 首页文案常量（逐字取自原版 home 命名空间的 i18n）。
 *
 * 原版首页走 vue-i18n（home 命名空间），取值见原版构建产物
 * assets/js/index-8E-ewyVQ.js 的 `home:{...}`。
 *
 * ⚠️ vben 复刻版全站没有 vue-i18n 框架 ⇒ 首页文案集中在这里，
 *    保证「与原版逐字一致」这一条可核对。
 */
export const HOME_TEXT = {
  /** 欢迎语（原版 i18n 保留，首页组件不单独渲染）。 */
  welcome: '欢迎使用',
  /** 集群概览区（首页不再单独渲染标题，原版只用它做区域名）。 */
  clusterCards: '集群概览',
  resourceCount: '资源对象计数',
  nodePodDistribution: '节点 Pod 分布',
  abnormalWorkloads: '异常工作负载',
  recentEvents: '最近事件',
  noAccessibleClusters: '暂无可访问的集群',
  loadFailed: '该模块数据加载失败',
  noAbnormalWorkloads: '所有工作负载运行正常',
  noRecentEvents: '暂无最近事件',
  loading: '加载中...',
  healthy: '健康',
  unhealthy: '异常',
  unknown: '未知',
  retry: '重试',
  kind: '类型',
  name: '名称',
  namespace: '命名空间',
  reason: '原因',
  message: '消息',
  time: '时间',
  cronJobLastRunSucceeded: '最近一次调度成功',
  cronJobLastRunFailed: '有调度记录但无成功记录',
  /** 原版 i18n：'仅显示前 {n} 条'。 */
  onlyFirstN: (n: number) => `仅显示前 ${n} 条`,
} as const;

/** 集群健康状态取值（原版枚举：error / ready / unknown）。 */
export const HEALTH_STATUS = {
  error: 'error',
  ready: 'ready',
  unknown: 'unknown',
} as const;
