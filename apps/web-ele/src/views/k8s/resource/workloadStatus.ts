/**
 * 工作负载（Deployment / StatefulSet / DaemonSet）发布状态的**纯计算层**。
 *
 * 真相源：原版 kuboard v4.3.7.1 的 `workloadStatus-DaTBzgG1.js`（逐字移植）。
 * 该 chunk 导出两个函数：
 *   · `a` = 完整状态（下面 computeWorkloadStatus）
 *   · `r` = 精简三元组（ready / desired / actual），用于列表页徽标
 *
 * 关键口径（原版逐字）：
 *   · desired：DaemonSet 用 status.desiredNumberScheduled，其余用 spec.replicas
 *   · ready：DaemonSet 用 status.numberReady，其余用 status.readyReplicas
 *   · available：DaemonSet 用 status.numberAvailable，其余用 status.availableReplicas
 *   · updated：DaemonSet 用 status.updatedNumberScheduled，其余用 status.updatedReplicas
 *   · current：StatefulSet 用 status.currentReplicas，其余用 status.replicas
 *   · unavailable：StatefulSet 恒 0；DaemonSet = max(0, desired - available)；
 *     其余 = status.unavailableReplicas
 *   · phase：paused → scaledToZero → failed → complete → progressing
 *   · progressPercent = round(ready / desired * 100)，desired<=0 时 0
 *   · showAvailable / showUnavailable：StatefulSet 恒 false（该形态不展示这两项）
 */

/** 发布阶段。 */
export type WorkloadPhase =
  | 'complete'
  | 'failed'
  | 'paused'
  | 'progressing'
  | 'scaledToZero';

/** 进度条状态（el-progress 的 status）。 */
export type WorkloadProgressStatus = '' | 'exception' | 'success' | 'warning';

/** 完整的工作负载发布状态。 */
export interface WorkloadStatus {
  /** 可用副本数。 */
  available: number;
  /** 异常条件（Available/Progressing/ReplicaFailure 为 False 或 Unknown）。 */
  abnormalConditions: {
    message: string;
    reason: string;
    type: string;
  }[];
  /** 当前副本数（StatefulSet 用 currentReplicas）。 */
  current: number;
  /** 失败条件（ReplicaFailure=True / Progressing=False）。 */
  failureConditions: {
    message: string;
    reason: string;
    status: string;
    type: string;
  }[];
  /** 期望副本数。 */
  desired: number;
  /** 是否 DaemonSet。 */
  isDaemonSet: boolean;
  /** 是否 StatefulSet。 */
  isStatefulSet: boolean;
  /** 错调度副本数（仅 DaemonSet）。 */
  misscheduled: number;
  /** 已调度副本数（DaemonSet 用 currentNumberScheduled）。 */
  scheduled: number;
  /** 发布阶段。 */
  phase: WorkloadPhase;
  /** 进度百分比 0-100。 */
  progressPercent: number;
  /** 进度条状态。 */
  progressStatus: WorkloadProgressStatus;
  /** 是否处于暂停（spec.paused）。 */
  paused: boolean;
  /** 就绪副本数。 */
  ready: number;
  /** 是否展示「可用」指标（StatefulSet 恒 false）。 */
  showAvailable: boolean;
  /** 是否展示「不可用」指标（StatefulSet 恒 false）。 */
  showUnavailable: boolean;
  /** 不可用副本数。 */
  unavailable: number;
  /** 已更新副本数。 */
  updated: number;
}

/**
 * 不可用副本数（原版逐字）。
 *
 * DaemonSet ⇒ max(0, 期望 - 可用)；StatefulSet ⇒ 恒 0；其余 ⇒ unavailableReplicas。
 * 拆成函数是因为 oxfmt 会抹掉嵌套三元的括号，而 eslint 又要求加括号。
 */
function unavailableOf(
  isDaemonSet: boolean,
  isStatefulSet: boolean,
  desired: number,
  available: number,
  status: any,
): number {
  if (isDaemonSet) return Math.max(0, desired - available);
  if (isStatefulSet) return 0;
  return num(status.unavailableReplicas);
}

/** 取整数，原版用 Number(x ?? 0) 且非有限值回落 0。 */
function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 失败条件筛选（原版 w()）。
 *
 * 原版逐字：ReplicaFailure → status === 'True'；Progressing → status === 'False'；
 * 其余类型 → 一律不算失败。
 */
function pickFailureConditions(
  conditions: any[],
): WorkloadStatus['failureConditions'] {
  return conditions
    .filter((c) => {
      if (!c || typeof c.type !== 'string') return false;
      if (c.type === 'ReplicaFailure') return c.status === 'True';
      if (c.type === 'Progressing') return c.status === 'False';
      return false;
    })
    .map((c) => ({
      message: String(c?.message ?? ''),
      reason: String(c?.reason ?? ''),
      status: String(c?.status ?? ''),
      type: String(c?.type ?? ''),
    }));
}

/**
 * 异常条件筛选（原版 A()）。
 *
 * 原版逐字：只取 {Available, Progressing, ReplicaFailure} 三类，
 * 且 status 为 'False' 或 'Unknown'。
 */
function pickAbnormalConditions(
  conditions: any[],
): WorkloadStatus['abnormalConditions'] {
  const watch = new Set(['Available', 'Progressing', 'ReplicaFailure']);
  return conditions
    .filter((c) => c && typeof c.type === 'string' && watch.has(c.type))
    .filter((c) => c.status === 'False' || c.status === 'Unknown')
    .map((c) => ({
      message: String(c?.message ?? ''),
      reason: String(c?.reason ?? ''),
      type: String(c?.type ?? ''),
    }));
}

/** 计算工作负载发布状态（逐字移植原版 workloadStatus.js 的 `N`）。 */
export function computeWorkloadStatus(obj: any): WorkloadStatus {
  const isDaemonSet = obj?.kind === 'DaemonSet';
  const isStatefulSet = obj?.kind === 'StatefulSet';
  const status = obj?.status ?? {};
  const conditions: any[] = Array.isArray(status.conditions)
    ? status.conditions
    : [];

  const desired = num(
    isDaemonSet ? status.desiredNumberScheduled : obj?.spec?.replicas,
  );
  const ready = num(isDaemonSet ? status.numberReady : status.readyReplicas);
  const available = num(
    isDaemonSet ? status.numberAvailable : status.availableReplicas,
  );
  const updated = num(
    isDaemonSet ? status.updatedNumberScheduled : status.updatedReplicas,
  );
  const replicas = num(status.replicas);
  const current = isStatefulSet ? num(status.currentReplicas) : replicas;
  const misscheduled = isDaemonSet ? num(status.numberMisscheduled) : 0;
  const unavailable = unavailableOf(
    isDaemonSet,
    isStatefulSet,
    desired,
    available,
    status,
  );
  const paused = obj?.spec?.paused === true;

  const failures = pickFailureConditions(conditions);
  const healthy = isStatefulSet
    ? ready >= desired && updated >= desired
    : ready >= desired && updated >= desired && available >= desired;
  const hasUnscheduled = isDaemonSet
    ? desired > ready
    : ready > desired || current > desired;

  let phase: WorkloadPhase;
  if (paused) phase = 'paused';
  else if (desired === 0) phase = 'scaledToZero';
  else if (failures.length > 0) phase = 'failed';
  else if (healthy && !hasUnscheduled) phase = 'complete';
  else phase = 'progressing';

  const progressPercent =
    desired <= 0 ? 0 : Math.min(100, Math.round((ready / desired) * 100));

  const progressStatus = progressStatusOf(phase, desired, ready);

  return {
    abnormalConditions: pickAbnormalConditions(conditions),
    available,
    current,
    failureConditions: failures,
    desired,
    isDaemonSet,
    isStatefulSet,
    misscheduled,
    // 原版逐字：DaemonSet 用 status.currentNumberScheduled（已调度到节点的容器组数），
    // 其它用 status.replicas。之前误用 desiredNumberScheduled ⇒ 「已调度」
    // 恒等于期望、且「N 个节点尚未调度容器组」告警永远不出现。
    scheduled: isDaemonSet ? num(status.currentNumberScheduled) : replicas,
    phase,
    progressPercent,
    progressStatus,
    paused,
    ready,
    showAvailable: !isStatefulSet,
    showUnavailable: !isStatefulSet,
    unavailable,
    updated,
  };
}

/**
 * 进度条状态（原版逐字）。
 *
 * 缩容到 0 ⇒ 无状态；失败 ⇒ exception；完成 ⇒ success；
 * 就绪为 0 ⇒ exception；其余 ⇒ warning。
 */
function progressStatusOf(
  phase: WorkloadPhase,
  desired: number,
  ready: number,
): WorkloadProgressStatus {
  if (desired === 0) return '';
  if (phase === 'failed') return 'exception';
  if (phase === 'complete') return 'success';
  if (ready === 0) return 'exception';
  return 'warning';
}

/** 阶段 → 徽标色调（原版 WorkloadStatusStrip 的 tone 映射）。 */
export function workloadPhaseTone(
  phase: WorkloadPhase,
): 'danger' | 'info' | 'success' | 'warning' {
  if (phase === 'failed') return 'danger';
  if (phase === 'complete') return 'success';
  if (phase === 'progressing') return 'warning';
  return 'info';
}

/**
 * 阶段 → 徽标文案（原版 i18n rollout* 系列的中文口径，逐字）。
 *
 * 原版 WorkloadStatusStrip 的 Y() 判定顺序：
 *   paused ⇒「已暂停」；
 *   failed ⇒「失败」；complete ⇒「已完成」；progressing ⇒「进行中」；
 *   其余（scaledToZero）⇒ DaemonSet「尚未调度」/ 其它「已缩容到 0」。
 */
export function workloadPhaseText(
  phase: WorkloadPhase,
  isDaemonSet: boolean,
): string {
  switch (phase) {
    case 'complete': {
      return '已完成';
    }
    case 'failed': {
      return '失败';
    }
    case 'paused': {
      return '已暂停';
    }
    case 'progressing': {
      return '进行中';
    }
    default: {
      return isDaemonSet ? '尚未调度' : '已缩容到 0';
    }
  }
}

/**
 * 发布指标项（原版 strip 的 metrics 列表）。
 *
 * 原版 WorkloadStatusStrip 的 G() 逐字口径：
 *   期望(desired) → 就绪(ready)
 *     → 可用(available)〔非 StatefulSet〕或 当前(current)〔StatefulSet〕
 *     → 已调度(scheduled，仅 DaemonSet)
 *     → 最新(updated) → 不可用(unavailable)〔非 StatefulSet〕
 *
 * ⚠️「最新」= updated、「当前」= current（原版 zh 语言包逐字如此）。
 * 之前误标成「最新=current / 已更新=updated」，并多渲染了一个指标项。
 */
export interface WorkloadMetric {
  /** 指标键。 */
  key: string;
  /** 中文标签。 */
  label: string;
  /** 完整版本号（currentRevision / updateRevision）。 */
  revision?: string;
  /** 短版本号（原版 v()：取 '-' 分段最后一段的前 6 位）。 */
  revisionShort?: string;
  /** 色调（空串 = 中性）。 */
  tone: '' | 'danger' | 'success' | 'warning';
  /** 悬浮提示（无则不渲染 tooltip）。 */
  tip?: string;
  /** 数值。 */
  value: number;
}

/** 指标悬浮提示文案（原版 zh 语言包 statusOverview.* 逐字）。 */
const METRIC_TIPS = {
  available:
    'Ready 且持续满足 minReadySeconds（minReadySeconds=0 时与就绪相等）',
  ready: '容器组 Ready 条件为 True（不包含 minReadySeconds）',
  scheduled: '已调度到节点的容器组数（currentNumberScheduled）',
  unavailable: '派生值：期望 - 可用（DaemonSet 没有原生的不可用字段）',
} as const;

/**
 * 短版本号（原版 podsList 的 v()）。
 *
 * 原版逐字：取 '-' 分段后的**最后一段**的前 6 位；
 * 例：「alert-platform-api-55496ff6bf」⇒「55496f」。
 */
export function shortRevision(value: unknown, length = 6): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const parts = trimmed.split('-').filter(Boolean);
  const last = parts.at(-1) ?? trimmed;
  const size = Number.isInteger(length) && length > 0 ? length : 6;
  return last.slice(0, size);
}

/** 就绪指标色调（原版：达标=success / 为 0=danger / 不足=warning）。 */
function readyTone(status: WorkloadStatus): WorkloadMetric['tone'] {
  if (status.desired <= 0) return '';
  if (status.ready >= status.desired) return 'success';
  if (status.ready === 0) return 'danger';
  return 'warning';
}

/** 不可用指标色调（原版：>0 时 failed ⇒ danger，其余 ⇒ warning）。 */
function unavailableTone(status: WorkloadStatus): WorkloadMetric['tone'] {
  if (status.unavailable <= 0) return '';
  return status.phase === 'failed' ? 'danger' : 'warning';
}

/** 指标集合（逐字对齐原版 G()）。 */
export function workloadMetrics(
  status: WorkloadStatus,
  obj?: any,
): WorkloadMetric[] {
  const currentRevision = String(obj?.status?.currentRevision ?? '');
  const updateRevision = String(obj?.status?.updateRevision ?? '');
  const out: WorkloadMetric[] = [
    {
      key: 'desired',
      label: '期望',
      tone: '',
      tip: status.isDaemonSet ? METRIC_TIPS.scheduled : undefined,
      value: status.desired,
    },
    {
      key: 'ready',
      label: '就绪',
      tone: readyTone(status),
      tip: METRIC_TIPS.ready,
      value: status.ready,
    },
  ];
  if (status.showAvailable) {
    out.push({
      key: 'available',
      label: '可用',
      tone: '',
      tip: status.isDaemonSet ? METRIC_TIPS.available : undefined,
      value: status.available,
    });
  } else {
    out.push({
      key: 'current',
      label: '当前',
      revision: currentRevision || undefined,
      revisionShort: shortRevision(currentRevision) || undefined,
      tone: '',
      value: status.current,
    });
  }
  if (status.isDaemonSet) {
    out.push({
      key: 'scheduled',
      label: '已调度',
      tone: status.scheduled < status.desired ? 'warning' : '',
      tip: METRIC_TIPS.scheduled,
      value: status.scheduled,
    });
  }
  out.push({
    key: 'updated',
    label: '最新',
    revision: updateRevision || undefined,
    revisionShort: shortRevision(updateRevision) || undefined,
    tone: '',
    value: status.updated,
  });
  if (status.showUnavailable) {
    out.push({
      key: 'unavailable',
      label: '不可用',
      tone: unavailableTone(status),
      tip: status.isDaemonSet ? METRIC_TIPS.unavailable : undefined,
      value: status.unavailable,
    });
  }
  return out;
}

/** DaemonSet 专属告警条（原版 strip 的 V()）。 */
export interface WorkloadAlert {
  /** 展开后的详情文案。 */
  detail: string;
  /** 告警键。 */
  key: string;
  /** 标题（含数量）。 */
  title: string;
}

/**
 * DaemonSet 告警条（原版 V() 逐字）。
 *
 *   · misscheduled > 0 ⇒「N 个实例运行在不该运行的节点上」；
 *   · desired - scheduled > 0 ⇒「N 个节点尚未调度容器组」。
 */
export function workloadAlerts(status: WorkloadStatus): WorkloadAlert[] {
  if (!status.isDaemonSet) return [];
  const out: WorkloadAlert[] = [];
  if (status.misscheduled > 0) {
    out.push({
      detail:
        'numberMisscheduled > 0 通常表示节点选择器 / 亲和性变更后，旧容器组未被驱逐。',
      key: 'misscheduled',
      title: `${status.misscheduled} 个实例运行在不该运行的节点上`,
    });
  }
  const notScheduled = Math.max(0, status.desired - status.scheduled);
  if (notScheduled > 0) {
    out.push({
      detail: `期望 ${status.desired}（等于节点数），但仅 ${status.scheduled} 个已调度 —— 控制器还未完成调度。`,
      key: 'notScheduled',
      title: `${notScheduled} 个节点尚未调度容器组`,
    });
  }
  return out;
}

/** 是否属于「工作负载」（原版网络页签与发布进度的适用对象）。 */
export function isWorkloadResource(resource: string): boolean {
  return (
    resource === 'deployments' ||
    resource === 'statefulsets' ||
    resource === 'daemonsets'
  );
}
