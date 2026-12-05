/**
 * K8s 资源 kind 的**中文名**（决定「新增」弹窗标题里的 {resource}）。
 *
 * 上游真相源：原版主包 `index-BKoGh5c-.js` 的 vue-i18n 词典 `kind.<apiGroup|api>.<resource>`
 * （原版 create 弹窗模板：`$t('title', { resource: $t(\`kind.\${apiGroup||'api'}.\${resource}\`) })`，
 *  zh 的 title 是字面量模板 `创建 {resource} 对象`，前后各一个空格）。
 *
 * ⚠️ 两个必须照抄的行为：
 *   ① 词典**不是**菜单标题（menu.yaml 的 title）。反例：csidrivers 的菜单标题是
 *      「CSI 驱动程序」，而原版弹窗标题是「创建 kind.storage.k8s.io.csidrivers 对象」
 *      —— 因为 i18n 词典里没有这条 kind 键，vue-i18n 缺键时回落到**键名本身**；
 *   ② 核心组（apiGroup 为空）的键前缀是字面量 `api`（`kind.api.pods`），不是空串。
 *
 * 下方词典是原版 zh 词典 `kind:` 子树的**逐条转录**（共 26 条，含 6 条
 * clusterId/clusterName/apiVersion/apiGroup/resource/verbs 这类字段名条目，
 * 只转录资源条目；字段名条目本仓用固定中文，见各对话框）。
 */
const KIND_ZH: Record<string, string> = {
  'api.configmaps': '配置字典',
  'api.containers': '容器',
  'api.limitranges': '限制范围',
  'api.namespaces': '名称空间',
  'api.nodes': '节点',
  'api.persistentvolumeclaims': '存储卷声明',
  'api.persistentvolumes': '存储卷',
  'api.pods': '容器组',
  'api.resourcequotas': '资源配额',
  'api.secrets': '密文',
  'api.services': '服务',
  'apps.daemonsets': '守护进程集',
  'apps.deployments': '部署',
  'apps.replicasets': '副本集',
  'apps.statefulsets': '有状态副本集',
  'autoscaling.horizontalpodautoscalers': '自动伸缩',
  'batch.cronjobs': '定时任务',
  'batch.jobs': '任务',
  'gateway.networking.k8s.io.gatewayclasses': '网关类',
  'gateway.networking.k8s.io.gateways': '网关',
  'gateway.networking.k8s.io.grpcroutes': 'GRPC 路由',
  'gateway.networking.k8s.io.httproutes': 'HTTP 路由',
  'gateway.networking.k8s.io.referencegrants': '引用授权',
  'gateway.networking.k8s.io.tcproutes': 'TCP 路由',
  'gateway.networking.k8s.io.tlsroutes': 'TLS 路由',
  'gateway.networking.k8s.io.udproutes': 'UDP 路由',
  'networking.k8s.io.ingresses': '路由',
  'networking.k8s.io.networkpolicies': '网络策略',
  'storage.k8s.io.storageclasses': '存储类',
};

/** i18n 键（缺键时原版显示的就是它）。 */
export function kindKey(apiGroup: string, resource: string): string {
  return `kind.${apiGroup || 'api'}.${resource}`;
}

/** kind 的显示名：词典命中则中文名，否则**原样显示 i18n 键**（对齐原版回落行为）。 */
export function kindLabel(apiGroup: string, resource: string): string {
  // 词典键是 <apiGroup|api>.<resource>（i18n 实际键另有 kind. 前缀）
  return (
    KIND_ZH[`${apiGroup || 'api'}.${resource}`] ?? kindKey(apiGroup, resource)
  );
}
