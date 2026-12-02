/**
 * CSV 导出列白名单（对齐上游 v4.3.7.1 ClusterCacheExportController.ExportColumns）。
 *
 * ⚠️ key 必须与服务端白名单**逐字一致**（服务端只认白名单里的 key），
 *    header 是写进 CSV 首行的表头文案（按界面语言下发，服务端原样写入）。
 *    首版只支持三类资源：nodes / pods / apps-deployments。
 */

/** 导出列定义。 */
export interface ExportColumnDef {
  /** CSV 首行表头。 */
  header: string;
  /** 列键（服务端白名单键）。 */
  key: string;
}

/** nodes 22 列（顺序 = 上游 ExportColumns.NODES）。 */
const NODE_COLUMNS: ExportColumnDef[] = [
  { key: 'name', header: '名称' },
  { key: 'cluster', header: '集群' },
  { key: 'status', header: '状态' },
  { key: 'roles', header: '角色' },
  { key: 'cordon', header: '调度状态' },
  { key: 'internalIp', header: '内部 IP' },
  { key: 'kubeletVersion', header: 'Kubelet 版本' },
  { key: 'osImage', header: '操作系统' },
  { key: 'kernelVersion', header: '内核版本' },
  { key: 'containerRuntime', header: '容器运行时' },
  { key: 'architecture', header: '架构' },
  { key: 'cpuCapacity', header: 'CPU 容量' },
  { key: 'cpuAllocatable', header: 'CPU 可分配' },
  { key: 'memoryCapacity', header: '内存容量' },
  { key: 'memoryAllocatable', header: '内存可分配' },
  { key: 'podsCapacity', header: 'Pods 容量' },
  { key: 'podsAllocatable', header: 'Pods 可分配' },
  { key: 'labels', header: '标签' },
  { key: 'taints', header: '污点' },
  { key: 'podCidr', header: 'Pod CIDR' },
  { key: 'providerId', header: 'Provider ID' },
  { key: 'creationTimestamp', header: '创建时间' },
];

/** pods 10 列（顺序 = 上游 ExportColumns.PODS）。 */
const POD_COLUMNS: ExportColumnDef[] = [
  { key: 'name', header: '名称' },
  { key: 'cluster', header: '集群' },
  { key: 'namespace', header: '命名空间' },
  { key: 'status', header: '状态' },
  { key: 'restarts', header: '重启次数' },
  { key: 'node', header: '节点' },
  { key: 'podIp', header: 'Pod IP' },
  { key: 'qos', header: 'QoS' },
  { key: 'images', header: '镜像' },
  { key: 'creationTimestamp', header: '创建时间' },
];

/** deployments 9 列（顺序 = 上游 ExportColumns.DEPLOYMENTS）。 */
const DEPLOYMENT_COLUMNS: ExportColumnDef[] = [
  { key: 'name', header: '名称' },
  { key: 'cluster', header: '集群' },
  { key: 'namespace', header: '命名空间' },
  { key: 'ready', header: '就绪副本' },
  { key: 'updated', header: '已更新副本' },
  { key: 'available', header: '可用副本' },
  { key: 'images', header: '镜像' },
  { key: 'strategy', header: '更新策略' },
  { key: 'creationTimestamp', header: '创建时间' },
];

/** 白名单表（键 = apiGroup|resource）。 */
const EXPORT_COLUMNS: Record<string, ExportColumnDef[]> = {
  '|nodes': NODE_COLUMNS,
  '|pods': POD_COLUMNS,
  'apps|deployments': DEPLOYMENT_COLUMNS,
};

/** 取某资源的可导出列（不支持导出时返回空数组）。 */
export function exportColumnsOf(
  apiGroup: string,
  resource: string,
): ExportColumnDef[] {
  return EXPORT_COLUMNS[`${apiGroup || ''}|${resource}`] ?? [];
}

/** 该资源是否支持 CSV 导出（首版仅 nodes / pods / deployments）。 */
export function isExportable(apiGroup: string, resource: string): boolean {
  return exportColumnsOf(apiGroup, resource).length > 0;
}
