/**
 * 列表「就绪」列的标签颜色与悬浮提示（#741，对齐原版 v4.3.7.3）。
 *
 * 真相源（原版产物，逐字对照）：
 *   · Deployment 列表 `index-WMB8V_GM.js` 的 `pt()` / `k()` / `ct()`；
 *     判定复用 `workloadStatus-DaTBzgG1.js` 的 `N()`（phase）与 `C()`（tone）。
 *   · StatefulSet 列表 `index-ByodViIM.js` 的 `B()`（tone `We` / 提示 `Be` / 条件 `Fe`）。
 *   · DaemonSet 列表 `index-BxKHWUX1.js` 的 `S()`（tone `Qe` / 提示 `Xe` / 条件 `Ze`）。
 *
 * 口径要点：
 *   · Deployment 的标签颜色由**发布阶段**决定：failed→danger、progressing→warning、
 *     complete→success、paused / scaledToZero→info；只有 failed / progressing 才挂悬浮提示。
 *   · StatefulSet / DaemonSet 的标签颜色按「就绪数 vs 期望数」：有三种 + primary。
 *   · 提示框根元素类名：`deployment-tooltip` / `sts-tooltip` / `ds-tooltip`，
 *     行结构 `.tt-row`（值带 `.text-mono` 或不带，逐行对照原版）。
 *   · Pod / ReplicaSet 等不在本模块（原版未取到证据，保持现状）。
 */

import type { WorkloadPhase } from './workloadStatus';

import { computeWorkloadStatus, workloadPhaseTone } from './workloadStatus';

/** el-tag 的 type（原版四种 + primary）。 */
export type ReadyTagType =
  | 'danger'
  | 'info'
  | 'primary'
  | 'success'
  | 'warning';

/** 悬浮提示里的一条副本/进度行。 */
export interface ReadyTipRow {
  /** 左侧文案。 */
  label: string;
  /** 右侧取值。 */
  value: string;
  /** 值是否用等宽字体（原版 `text-mono`）。 */
  mono: boolean;
  /** 是否告警色（原版 `tt-warn`）。 */
  warn: boolean;
  /** 仅 Deployment 的「状态」行：值再加 `tt-phase`。 */
  phase?: boolean;
}

/** 悬浮提示里的一条 Condition。 */
export interface ReadyTipCondition {
  message: string;
  reason: string;
  status: string;
  type: string;
}

/** 「就绪」单元的全部呈现信息。 */
export interface ReadyCell {
  /** 标签文本，如 `1/2`。 */
  text: string;
  /** 标签语义色。 */
  type: ReadyTagType;
  /** 是否需要悬浮提示。 */
  needAttention: boolean;
  /** 提示框根类名。 */
  tooltipClass: 'deployment-tooltip' | 'ds-tooltip' | 'sts-tooltip';
  /** 提示框里的行（不含 condition 与底部常见原因）。 */
  rows: ReadyTipRow[];
  /** 提示框里的 condition 列表。 */
  conditions: ReadyTipCondition[];
  /** 提示框底部的「常见原因」文案。 */
  commonCauses: string;
}

/** 数值归一（原版 `Number(x ?? 0)`，非有限值回落 0）。 */
function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

const COMMON_CAUSES =
  '常见原因：镜像拉取失败 / 资源不足 / 健康检查未通过 / ConfigMap 或 Secret 不存在';
const COMMON_CAUSES_DS = `${COMMON_CAUSES} / 节点标签不匹配选择器`;

/** 发布阶段的中文文案（原版 DeploymentExpandedRow 的 phase* 文案）。 */
function phaseZh(phase: WorkloadPhase): string {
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
    case 'scaledToZero': {
      return '已缩容到 0';
    }
    default: {
      return '进行中';
    }
  }
}

/** 取对象的 conditions 数组（原版只看 Array 形态）。 */
function conditionsOf(obj: any): any[] {
  const list = obj?.status?.conditions;
  return Array.isArray(list) ? list : [];
}

/**
 * Deployment：失败条件在前，再补异常条件（按 type 去重，总数封顶 3）。
 *
 * 原版 `pt()` 直接把 `workloadStatus` 的两份条件数组拼起来；原版
 * `A()`（abnormalConditions）返回的是**原始 condition 对象**（带 status）。
 * 复刻 `workloadStatus.ts` 的 `abnormalConditions` 只留 message/reason/type，
 * 所以这里从原始 conditions 补一遍，保住 status（Unknown 也要能分辨）。
 */
function deploymentConditions(obj: any): ReadyTipCondition[] {
  const status = computeWorkloadStatus(obj);
  const out: ReadyTipCondition[] = status.failureConditions.map((c) => ({
    message: c.message,
    reason: c.reason,
    status: c.status,
    type: c.type,
  }));
  const watch = new Set(['Available', 'Progressing', 'ReplicaFailure']);
  for (const c of conditionsOf(obj)) {
    if (out.length >= 3) break;
    if (!c || typeof c.type !== 'string' || !watch.has(c.type)) continue;
    if (c.status !== 'False' && c.status !== 'Unknown') continue;
    if (out.some((k) => k.type === c.type)) continue;
    out.push({
      message: String(c?.message ?? ''),
      reason: String(c?.reason ?? ''),
      status: String(c?.status ?? ''),
      type: String(c.type),
    });
  }
  return out;
}

/** 条件优先级表（StatefulSet：Available 0 / Progressing 1 / ReplicaFailure 2）。 */
const STS_CONDITION_ORDER: Record<string, number> = {
  Available: 0,
  Progressing: 1,
  ReplicaFailure: 2,
};

/** DaemonSet 只看 Available。 */
const DS_CONDITION_ORDER: Record<string, number> = { Available: 0 };

/**
 * 取异常条件：status 为 False/Unknown，按优先级排序，最多 3 条。
 * （原版 StatefulSet `Fe` / DaemonSet `Ze` 逐字。）
 */
function abnormalConditionsOf(
  obj: any,
  order: Record<string, number>,
): ReadyTipCondition[] {
  return conditionsOf(obj)
    .filter((c) => c && (c.status === 'False' || c.status === 'Unknown'))
    .filter((c) => order[c.type] !== undefined)
    .toSorted((a, b) => (order[a.type] ?? 99) - (order[b.type] ?? 99))
    .slice(0, 3)
    .map((c) => ({
      message: String(c?.message ?? ''),
      reason: String(c?.reason ?? ''),
      status: String(c?.status ?? ''),
      type: String(c?.type ?? ''),
    }));
}

/** 「少 N / 多 N」文案（原版 diffShort / diffOver）。 */
function diffText(diff: number, unit: string): string {
  return diff > 0 ? `少 ${diff} ${unit}` : `多 ${-diff} ${unit}`;
}

/** Deployment 的「就绪」单元（原版 `pt()` + `k()`）。 */
function deploymentReadyCell(obj: any): ReadyCell {
  const status = computeWorkloadStatus(obj);
  const phase = status.phase;
  const needAttention = phase === 'failed' || phase === 'progressing';
  return {
    commonCauses: COMMON_CAUSES,
    conditions: needAttention ? deploymentConditions(obj) : [],
    needAttention,
    rows: needAttention ? deploymentTipRows(status) : [],
    text: `${status.ready}/${status.desired}`,
    tooltipClass: 'deployment-tooltip',
    type: workloadPhaseTone(phase),
  };
}

/** Deployment 提示框的一行。 */
function tipRow(
  label: string,
  value: string,
  mono: boolean,
  warn: boolean,
): ReadyTipRow {
  return { label, mono, value, warn };
}

/**
 * Deployment 提示框的行（原版 `k()` 的 e.push 顺序，逐条对齐）。
 *
 * 行顺序：状态 → 期望/就绪 → 进度（差值为 0 时省略）→ 可用/最新 →
 *        当前副本（当前数≠期望数时）→ 不可用（> 0 时）。
 */
function deploymentTipRows(status: {
  available: number;
  current: number;
  desired: number;
  phase: WorkloadPhase;
  ready: number;
  unavailable: number;
  updated: number;
}): ReadyTipRow[] {
  const diff = status.desired - status.ready;
  const rows: ReadyTipRow[] = [
    tipRow('状态', phaseZh(status.phase), true, false),
    tipRow('期望 / 就绪', `${status.desired} / ${status.ready}`, true, false),
  ];
  if (diff !== 0)
    rows.push(tipRow('进度', diffText(diff, '个副本'), false, true));
  rows.push(
    tipRow(
      '可用 / 最新',
      `${status.available} / ${status.updated}`,
      true,
      false,
    ),
  );
  if (status.current !== status.desired) {
    rows.push(
      tipRow(
        '当前副本',
        `${status.current}（实际副本数与期望不一致（滚动更新 / 缩容进行中））`,
        true,
        true,
      ),
    );
  }
  if (status.unavailable > 0) {
    rows.push(tipRow('不可用', String(status.unavailable), true, true));
  }
  // 「状态」行的值要加 tt-phase（原版 `<span class="text-mono tt-phase">`）。
  return rows.map((r) => (r.label === '状态' ? { ...r, phase: true } : r));
}

/** StatefulSet 的标签颜色（原版 `We(readyReplicas, spec.replicas)`）。 */
function stsTone(desired: number, ready: number): ReadyTagType {
  if (desired === ready) return 'success';
  if (ready === 0) return 'warning';
  if (desired === 0) return 'danger';
  return 'primary';
}

/** StatefulSet 的「就绪」单元（原版 `B()`）。 */
function statefulSetReadyCell(obj: any): ReadyCell {
  const desired = num(obj?.spec?.replicas);
  const ready = num(obj?.status?.readyReplicas);
  const needAttention = !(desired === 0 && ready === 0) && desired !== ready;
  const rows: ReadyTipRow[] = needAttention
    ? [
        {
          label: '期望 / 就绪',
          value: `${desired} / ${ready}`,
          mono: true,
          warn: false,
        },
        {
          label: '进度',
          value: diffText(desired - ready, '个副本'),
          mono: false,
          warn: true,
        },
      ]
    : [];
  return {
    commonCauses: COMMON_CAUSES,
    conditions: needAttention
      ? abnormalConditionsOf(obj, STS_CONDITION_ORDER)
      : [],
    needAttention,
    rows,
    text: `${ready}/${desired}`,
    tooltipClass: 'sts-tooltip',
    type: stsTone(desired, ready),
  };
}

/** DaemonSet 的标签颜色（原版 `Qe(numberReady, desiredNumberScheduled)`）。 */
function dsTone(desired: number, ready: number): ReadyTagType {
  if (desired === 0) return 'warning';
  if (desired === ready) return 'success';
  if (ready === 0) return 'danger';
  return 'primary';
}

/** DaemonSet 的「就绪」单元（原版 `S()`）。 */
function daemonSetReadyCell(obj: any): ReadyCell {
  const desired = num(obj?.status?.desiredNumberScheduled);
  const ready = num(obj?.status?.numberReady);
  const needAttention = !(desired === 0 && ready === 0) && desired !== ready;
  const rows: ReadyTipRow[] = needAttention
    ? [
        {
          label: '期望 / 就绪',
          value: `${desired} / ${ready}`,
          mono: true,
          warn: false,
        },
        {
          label: '进度',
          value: diffText(desired - ready, '个 Pod'),
          mono: false,
          warn: true,
        },
      ]
    : [];
  return {
    commonCauses: COMMON_CAUSES_DS,
    conditions: needAttention
      ? abnormalConditionsOf(obj, DS_CONDITION_ORDER)
      : [],
    needAttention,
    rows,
    text: `${ready}/${desired}`,
    tooltipClass: 'ds-tooltip',
    type: dsTone(desired, ready),
  };
}

/**
 * 取一行的「就绪」单元。
 *
 * 只有 Deployment / StatefulSet / DaemonSet 走新口径；其它 kind 返回 null
 * （列表保持原有渲染）。
 */
export function readyCellOf(obj: any): null | ReadyCell {
  const kind = obj?.kind;
  if (kind === 'Deployment') return deploymentReadyCell(obj);
  if (kind === 'StatefulSet') return statefulSetReadyCell(obj);
  if (kind === 'DaemonSet') return daemonSetReadyCell(obj);
  return null;
}
