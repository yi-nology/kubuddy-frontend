/**
 * K8s 对象健康状态 —— **逐条对齐原版 v4.3.7.1 的 `Fr()`**（KubeObjectNode chunk）。
 *
 * 原版源码（`/assets/js/KubeObjectNode-Dl9JL8Mp.js`）里状态判定只有一个函数
 * `Fr(node)`，返回 `error` / `warning` / `success`，画布节点卡按它整卡着色
 * （success 白底、warning 橙底 #FF8807、error 红底 #F56C6C）。本文件按它的
 * 分支顺序 1:1 重写，保证同屏着色完全一致。
 *
 * 原版配套的三个判定函数（这里同名重写）：
 * · `vi(pod)`  —— 普通容器 + 初始化容器的状态列表；
 * · `Hr(pod)`  —— 有容器且**全部 ready**；
 * · `wo(conds, types)` —— conditions 里存在 type 命中且 status 为 False/Unknown；
 * · `Lr(obj, kind)` —— 工作负载「是否达到期望副本」的各 Kind 口径。
 *
 * ## 2026-12-11 变更（对齐原因）
 *
 * 之前本文件是「有意偏离原版」的口径（已完成 Pod 判正常、CrashLoop 判错误、
 * Ingress 无 LB 判正常、Event 判警告…）。但画布节点卡是**整卡按状态着色**的，
 * 口径不一致时两侧同屏肉眼可见地不一样：argus 命名空间的两个已完成 Pod 在原版
 * 是橙色告警卡、在本仓是白卡。因此本轮按原版 `Fr()` 逐条对齐，偏离全部撤销。
 *
 * 证据：
 * · 原版 `Fr()` 反查：`KubeObjectNode-Dl9JL8Mp.js`（线上 30895 直取）；
 * · 原版 DOM 取证：`.kube-object-node.status-warning`（bg rgb(255,136,7)）、
 *   `.status-badge.status-warning`（26px 白圆 + 镂空 ⓘ）；
 * · 集群侧取证：`kubectl -n argus get pods` —— argus-migrate-xdntz /
 *   argus-migrate-v12-4t99h 均为 phase=Succeeded（已完成 ⇒ 原版判警告）。
 */
export type ObjStatus = 'error' | 'success' | 'warning';

/** 数字字段取值（undefined / 字符串都能用）。 */
function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** 原版 `vi()`：普通容器 + 初始化容器的状态列表。 */
function containerStatuses(obj: any): any[] {
  const status = obj?.status ?? {};
  return [
    ...(status.containerStatuses ?? []),
    ...(status.initContainerStatuses ?? []),
  ];
}

/** 原版 `Hr()`：有容器且全部 ready。 */
function podReady(obj: any): boolean {
  const list = containerStatuses(obj);
  return list.length > 0 && list.every((cs) => cs?.ready === true);
}

/** 原版 `wo()`：conditions 里存在 type 命中、且 status 为 False/Unknown。 */
function hasBadCondition(obj: any, types: string[]): boolean {
  const conds = obj?.status?.conditions;
  if (!Array.isArray(conds)) return false;
  return conds.some(
    (c) =>
      (c?.status === 'False' || c?.status === 'Unknown') &&
      types.includes(c?.type),
  );
}

/** 原版 `Lr()`：工作负载是否达到期望副本（各 Kind 口径不同）。 */
function workloadReady(kind: string, obj: any): boolean {
  const spec = obj?.spec ?? {};
  const status = obj?.status ?? {};
  switch (kind) {
    case 'DaemonSet': {
      const desired =
        spec.desired ?? spec.replicas ?? status.desiredNumberScheduled ?? 1;
      return (status.numberReady ?? 0) >= desired;
    }
    case 'Deployment': {
      const replicas = spec.replicas ?? 1;
      return (
        (status.readyReplicas ?? 0) >= replicas &&
        (status.availableReplicas ?? 0) >= replicas
      );
    }
    case 'ReplicaSet':
    case 'StatefulSet': {
      const replicas = spec.replicas ?? 1;
      return (status.readyReplicas ?? 0) >= replicas;
    }
    default: {
      return true;
    }
  }
}

/** 原版：无状态语义的一律正常。 */
const ALWAYS_SUCCESS = new Set([
  'ClusterRole',
  'ClusterRoleBinding',
  'ConfigMap',
  'CSIDriver',
  'CSINode',
  'Endpoints',
  'EndpointSlice',
  'IngressClass',
  'Lease',
  'LimitRange',
  'MutatingWebhookConfiguration',
  'PriorityClass',
  'ResourceQuota',
  'Role',
  'RoleBinding',
  'RuntimeClass',
  'Secret',
  'Service',
  'ValidatingWebhookConfiguration',
  'VolumeAttachment',
]);

/** 对象 → 状态（与原版 `Fr()` 同分支、同顺序）。 */
export function objectStatus(obj: any): ObjStatus {
  const kind = String(obj?.kind ?? '');
  const phase = String(obj?.status?.phase ?? '');

  if (kind === 'Pod') {
    if (phase === 'Failed' || phase === 'Error') return 'error';
    if (phase === 'Pending' || phase === 'Terminating') return 'warning';
    if (!podReady(obj)) return 'warning';
    return 'success';
  }

  if (
    kind === 'Deployment' ||
    kind === 'StatefulSet' ||
    kind === 'ReplicaSet' ||
    kind === 'DaemonSet'
  ) {
    if (hasBadCondition(obj, ['Available', 'Ready', 'Progressing'])) {
      return 'error';
    }
    return workloadReady(kind, obj) ? 'success' : 'warning';
  }

  if (kind === 'Job') {
    if (num(obj?.status?.failed) > 0) return 'error';
    const active = num(obj?.status?.active);
    if (active === 0 && !obj?.status?.completionTime) return 'warning';
    return 'success';
  }

  if (kind === 'CronJob') {
    return obj?.spec?.suspend === true ? 'warning' : 'success';
  }

  if (kind === 'Node') {
    const conds: any[] = Array.isArray(obj?.status?.conditions)
      ? obj.status.conditions
      : [];
    const ready = conds.find((c) => c?.type === 'Ready');
    if (ready?.status === 'True') return 'success';
    if (ready?.status === 'Unknown') return 'warning';
    return 'error';
  }

  if (kind === 'PersistentVolumeClaim') {
    if (phase === 'Lost') return 'error';
    return phase === 'Pending' ? 'warning' : 'success';
  }

  if (ALWAYS_SUCCESS.has(kind)) return 'success';

  if (kind === 'GatewayClass') {
    const conds: any[] = Array.isArray(obj?.status?.conditions)
      ? obj.status.conditions
      : [];
    const accepted = conds.find((c) => c?.type === 'Accepted');
    return !accepted || accepted.status !== 'True' ? 'warning' : 'success';
  }

  if (kind === 'Gateway') {
    const conds: any[] = Array.isArray(obj?.status?.conditions)
      ? obj.status.conditions
      : [];
    const ready = conds.find((c) => c?.type === 'Ready');
    return !ready || ready.status !== 'True' ? 'warning' : 'success';
  }

  if (kind === 'HTTPRoute' || kind === 'GRPCRoute') {
    const parents: any[] = Array.isArray(obj?.status?.parents)
      ? obj.status.parents
      : [];
    const ok = parents.some((p) =>
      (p?.conditions ?? []).some(
        (c: any) => c?.type === 'Accepted' && c?.status === 'True',
      ),
    );
    return ok ? 'success' : 'warning';
  }

  if (kind === 'HorizontalPodAutoscaler') {
    const conds: any[] = Array.isArray(obj?.status?.conditions)
      ? obj.status.conditions
      : [];
    const able = conds.find((c) => c?.type === 'AbleToScale');
    if (able?.status === 'False') return 'error';
    if (able?.status === 'Unknown') return 'warning';
    return 'success';
  }

  if (kind === 'Ingress') {
    const lb = obj?.status?.loadBalancer;
    return !lb?.ingress || lb.ingress.length === 0 ? 'warning' : 'success';
  }

  // 默认分支：按 phase，再按 Available/Ready 条件。
  if (phase === 'Failed' || phase === 'Error') return 'error';
  if (phase === 'Pending' || phase === 'Terminating') return 'warning';
  if (hasBadCondition(obj, ['Available', 'Ready'])) return 'error';
  return 'success';
}

/** 取一组状态里最严重的一个（错误 > 警告 > 正常）。 */
export function worstStatus(list: ObjStatus[]): ObjStatus {
  if (list.includes('error')) return 'error';
  if (list.includes('warning')) return 'warning';
  return 'success';
}

/** 状态中文名。 */
export function statusLabel(status: ObjStatus): string {
  switch (status) {
    case 'error': {
      return '错误';
    }
    case 'warning': {
      return '警告';
    }
    default: {
      return '正常';
    }
  }
}
