/**
 * K8s 对象健康状态（对齐原版资源全景图的状态语义：正常 / 警告 / 错误）。
 *
 * 原版把状态用于三处：节点配色（primary / warning / danger）、工具条的
 * 「状态」过滤（正常 / 警告 / 错误）、分组配色。判定口径按工作负载的真实
 * 就绪语义给出，而不是只看 phase：
 *
 * · Pod        —— phase=Failed 或容器 Waiting 命中等错误原因 ⇒ 错误；
 *                 phase=Pending / 容器未 Ready ⇒ 警告；
 * · 工作负载   —— 期望副本 0 就绪 ⇒ 错误；部分就绪 ⇒ 警告；全部就绪 ⇒ 正常；
 * · PVC / PV   —— Pending / Lost / Released ⇒ 警告/错误；
 * · Node       —— Ready=False ⇒ 错误；被封锁 ⇒ 警告；
 * · 其余对象   —— 正常（原版对无状态语义的对象同样按正常渲染）。
 *
 * ## 与原版 v4.3.7.1 的口径差异（2026-12-03 逐对象对拍后确认保留）
 *
 * 拿同一份 911 条缓存对象跑原版 `Fr()`（KubeObjectNode/chunk_vi.js）与本文件，
 * 37 处结论不同（4.1%）。逐条定性后**保留本文件口径**，理由如下：
 *
 * 1. 已完成 Pod（phase=Succeeded）：原版因「容器未 Ready」判警告 —— 属误报，
 *    一次对拍里有 11 个已完成的 Job/Helm-hook Pod 被染黄。本文件判正常。
 * 2. CrashLoopBackOff / ErrImagePull 等：原版一律警告，本文件判错误（更准确）。
 * 3. 工作负载期望副本 >0 而就绪 0：原版按 conditions 判警告，本文件判错误。
 * 4. Ingress 无 status.loadBalancer.ingress：原版判警告，本文件判正常 —— 本类
 *    集群（hostPort/DaemonSet 入站）永远没有 LB 地址，判黄是长期噪音。
 * 5. Event.type=Warning：原版判正常，本文件判警告（事件节点也要能看出是告警）。
 *
 * 改这些之前先读这段：它们是**有意偏离**，不是漏对齐。原版 `Fr()` 的完整
 * 口径见该 chunk 的 Pod / 工作负载 / Job / Node / Ingress / Gateway* / HPA 分支。
 */
export type ObjStatus = 'error' | 'success' | 'warning';

/** 容器 Waiting 里按「错误」处理的原因（其余 Waiting 按警告）。 */
const ERROR_WAITING = new Set([
  'CrashLoopBackOff',
  'CreateContainerConfigError',
  'CreateContainerError',
  'ErrImageNeverPull',
  'ErrImagePull',
  'ImagePullBackOff',
  'InvalidImageName',
  'RunContainerError',
]);

/** 数字字段取值（undefined / 字符串都能用）。 */
function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** 工作负载副本状态：期望 0 就绪 ⇒ 错误，部分就绪 ⇒ 警告。 */
function workloadStatus(desired: number, ready: number): ObjStatus {
  if (desired > 0 && ready === 0) return 'error';
  if (ready < desired) return 'warning';
  return 'success';
}

/** Pod 状态。 */
function podStatus(obj: any): ObjStatus {
  const status = obj?.status ?? {};
  const phase = status.phase ?? '';
  if (phase === 'Failed') return 'error';
  const statuses: any[] = Array.isArray(status.containerStatuses)
    ? status.containerStatuses
    : [];
  for (const cs of statuses) {
    const waiting = cs?.state?.waiting;
    if (waiting) {
      return ERROR_WAITING.has(String(waiting.reason ?? ''))
        ? 'error'
        : 'warning';
    }
    const terminated = cs?.state?.terminated;
    if (terminated && num(terminated.exitCode) !== 0 && !cs?.lastState) {
      return 'warning';
    }
  }
  if (phase === 'Pending') return 'warning';
  if (phase === 'Unknown') return 'warning';
  // Running 但没有 Ready 容器（未过就绪探针）⇒ 警告
  if (phase === 'Running' && statuses.length > 0) {
    const allReady = statuses.every((cs) => cs?.ready === true);
    if (!allReady) return 'warning';
  }
  return 'success';
}

/** 工作负载（Deployment / StatefulSet / DaemonSet / ReplicaSet）。 */
function controllerStatus(kind: string, obj: any): ObjStatus {
  const status = obj?.status ?? {};
  const spec = obj?.spec ?? {};
  switch (kind) {
    case 'DaemonSet': {
      const desired = num(status.desiredNumberScheduled);
      const ready = num(status.numberReady);
      if (desired > 0 && ready === 0) return 'error';
      if (ready < desired) return 'warning';
      return 'success';
    }
    case 'Deployment': {
      const desired = spec.replicas === undefined ? 1 : num(spec.replicas);
      const ready = num(status.readyReplicas);
      const status0 = workloadStatus(desired, ready);
      if (status0 !== 'success') return status0;
      return num(status.unavailableReplicas) > 0 ? 'warning' : 'success';
    }
    default: {
      const desired = spec.replicas === undefined ? 1 : num(spec.replicas);
      return workloadStatus(desired, num(status.readyReplicas));
    }
  }
}

/** 对象 → 状态。 */
export function objectStatus(obj: any): ObjStatus {
  const kind = String(obj?.kind ?? '');
  switch (kind) {
    case 'CronJob': {
      return obj?.spec?.suspend === true ? 'warning' : 'success';
    }
    case 'DaemonSet':
    case 'Deployment':
    case 'ReplicaSet':
    case 'StatefulSet': {
      return controllerStatus(kind, obj);
    }
    case 'Event': {
      return obj?.type === 'Warning' ? 'warning' : 'success';
    }
    case 'Job': {
      if (num(obj?.status?.failed) > 0) return 'error';
      const conds: any[] = Array.isArray(obj?.status?.conditions)
        ? obj.status.conditions
        : [];
      if (conds.some((c) => c?.type === 'Failed')) return 'error';
      if (num(obj?.status?.active) > 0) return 'warning';
      return 'success';
    }
    case 'Namespace': {
      return obj?.status?.phase === 'Terminating' ? 'warning' : 'success';
    }
    case 'Node': {
      const conds: any[] = Array.isArray(obj?.status?.conditions)
        ? obj.status.conditions
        : [];
      const ready = conds.find((c) => c?.type === 'Ready');
      if (ready && ready.status !== 'True') return 'error';
      return obj?.spec?.unschedulable === true ? 'warning' : 'success';
    }
    case 'PersistentVolume': {
      const phase = String(obj?.status?.phase ?? '');
      if (phase === 'Failed') return 'error';
      return phase === 'Released' ? 'warning' : 'success';
    }
    case 'PersistentVolumeClaim': {
      const phase = String(obj?.status?.phase ?? '');
      if (phase === 'Lost') return 'error';
      return phase === 'Pending' ? 'warning' : 'success';
    }
    case 'Pod': {
      return podStatus(obj);
    }
    default: {
      return 'success';
    }
  }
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
