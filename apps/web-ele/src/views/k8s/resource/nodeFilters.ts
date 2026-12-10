/**
 * 节点页「添加筛选」的筛选条件模型与匹配逻辑。
 *
 * 规格来源：原版产物 FilterBar-CBAJqDzA.js（含 LabelFilterChip / TaintFilterChip /
 * StatusFilterChip 三个编辑器）与 zh-DSLMAh6f.js 的中文词条。
 *
 * 原版是**服务端**筛选（把条件塞进列表接口的 query）；复刻的通用资源页是客户端分页
 * ⇒ 这里按同一套语义做**客户端**匹配（可见结果一致，跨页统计口径见报告）。
 */

/** 标签匹配操作符。 */
export type LabelOperator =
  | 'equals'
  | 'exists'
  | 'in'
  | 'notEquals'
  | 'notExists'
  | 'notIn';

export interface LabelCondition {
  id: string;
  key: string;
  operator: LabelOperator;
  values: string[];
}

export interface TaintCondition {
  effect: string;
  id: string;
  key: string;
  value: string;
}

/** 节点状态筛选（互斥，只能选一个）。 */
export type NodeStatusFilter =
  | 'cordoned'
  | 'notReady'
  | 'ready'
  | 'schedulable';

export interface FilterConditions {
  labels: LabelCondition[];
  status: NodeStatusFilter[];
  taints: TaintCondition[];
}

/** 空条件（复刻原版 B() 的默认结构）。 */
export function emptyFilterConditions(): FilterConditions {
  return { labels: [], status: [], taints: [] };
}

/** 条件条目总数（标签 + 污点 + 状态）。 */
export function countConditions(conditions: FilterConditions): number {
  return (
    conditions.labels.length +
    conditions.taints.length +
    conditions.status.length
  );
}

/** 标签条件匹配（语义与原版 LabelFilterChip 一致）。 */
export function matchLabelCondition(
  labels: Record<string, string> | undefined,
  condition: LabelCondition,
): boolean {
  const has = Object.prototype.hasOwnProperty.call(labels ?? {}, condition.key);
  const value = has ? String((labels ?? {})[condition.key]) : '';
  const values = condition.values ?? [];
  switch (condition.operator) {
    case 'equals': {
      return has && values.includes(value);
    }
    case 'exists': {
      return has;
    }
    case 'in': {
      return has && values.includes(value);
    }
    case 'notEquals': {
      return has && !values.includes(value);
    }
    case 'notExists': {
      return !has;
    }
    case 'notIn': {
      return has && !values.includes(value);
    }
    default: {
      return true;
    }
  }
}

/** 污点条件匹配。 */
export function matchTaintCondition(
  taints: undefined | { effect?: string; key?: string; value?: string }[],
  condition: TaintCondition,
): boolean {
  return (taints ?? []).some((taint) => {
    if (taint?.key !== condition.key) {
      return false;
    }
    if (condition.value && taint?.value !== condition.value) {
      return false;
    }
    if (condition.effect && taint?.effect !== condition.effect) {
      return false;
    }
    return true;
  });
}

/** 节点状态匹配：就绪 / 未就绪 / 已封禁 / 可调度。 */
export function matchNodeStatus(obj: any, status: NodeStatusFilter): boolean {
  const conditions = obj?.status?.conditions ?? [];
  const ready = conditions.find((c: any) => c?.type === 'Ready');
  const isReady = ready?.status === 'True';
  const cordoned = obj?.spec?.unschedulable === true;
  switch (status) {
    case 'cordoned': {
      return cordoned;
    }
    case 'notReady': {
      return !isReady;
    }
    case 'ready': {
      return isReady;
    }
    case 'schedulable': {
      return !cordoned;
    }
    default: {
      return true;
    }
  }
}

/** 全部条件都命中才算命中。 */
export function matchesFilterConditions(
  obj: any,
  conditions: FilterConditions,
): boolean {
  const labels = obj?.metadata?.labels ?? {};
  const taints = obj?.spec?.taints ?? [];
  for (const condition of conditions.labels) {
    if (!matchLabelCondition(labels, condition)) {
      return false;
    }
  }
  for (const condition of conditions.taints) {
    if (!matchTaintCondition(taints, condition)) {
      return false;
    }
  }
  for (const status of conditions.status) {
    if (!matchNodeStatus(obj, status)) {
      return false;
    }
  }
  return true;
}

/** 条件在标签条上的文案（原版 tag-value）。 */
export function conditionText(
  condition: FilterConditions['labels'][number],
): string {
  switch (condition.operator) {
    case 'equals': {
      return `${condition.key}=${condition.values.join(',')}`;
    }
    case 'exists': {
      return `${condition.key} 存在`;
    }
    case 'in': {
      return `${condition.key} ∈ ${condition.values.join(',')}`;
    }
    case 'notEquals': {
      return `${condition.key}≠${condition.values.join(',')}`;
    }
    case 'notExists': {
      return `${condition.key} 不存在`;
    }
    case 'notIn': {
      return `${condition.key} ∉ ${condition.values.join(',')}`;
    }
    default: {
      return condition.key;
    }
  }
}

/** 污点条件文案。 */
export function taintText(condition: TaintCondition): string {
  const parts = [condition.key];
  if (condition.value) {
    parts.push(condition.value);
  }
  if (condition.effect) {
    parts.push(condition.effect);
  }
  return parts.join('=');
}
