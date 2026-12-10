/**
 * 通用资源页单元格的**原版口径**取值与标签形态。
 *
 * 规格来源（2026-12-10，20 环境）：
 *   · 原版活体 DOM（NodePort 30896，Java Kuboard v4.3.7.1）；
 *   · 原版前端产物 chunk：
 *       - HPA 列表页 index-DkGnlP7H.js + hpaListStatus-Dx8G90zN.js（状态判定算法）
 *       - CRD 列表页 index-D2fqRGxU.js（状态/作用范围标签）
 *       - Secrets 列表页 index-DvsWNT0b.js（类型/不可修改/计数标签）
 *       - NetworkPolicy 列表页 index-rES2Wrbq.js（策略类型标签）
 *       - PVC 列表页 index-CidEVpdl.js（状态标签 + 容量单元格）
 *       - 中文词条 message_zh-CC7uPPPo.js、networkPolicyInfo-VlhNGolZ.js 等。
 *
 * 这里只出**数据**（文本 + 标签类型），渲染由页面插槽完成。
 */

export type TagType = 'danger' | 'info' | 'primary' | 'success' | 'warning';

/** 单元格标签的统一形态。 */
export interface CellTag {
  /** 标签类型（el-tag 的 type）。 */
  tagType: TagType;
  /** 标签文本（原版字面文案）。 */
  text: string;
}

/**
 * HPA 状态（原版 hpaListStatus 的判定）：**只看 conditions**，不看副本数。
 *
 *   · AbleToScale=False 或 ScalingActive=False ⇒ 异常
 *   · AbleToScale=Unknown 或 ScalingActive=Unknown ⇒ 状态待确认
 *   · ScalingLimited=True ⇒ 已达副本上限（reason=TooFewReplicas 时是「已缩到下限」）
 *   · 其余 ⇒ 正常
 *
 * 复刻此前按 currentReplicas/maxReplicas 推算 ⇒ 没有 ScalingLimited 条件时也会报「已到上限」。
 */
export function hpaStatusOf(obj: any): CellTag {
  const conditions = (obj?.status?.conditions ?? []).filter(
    (c: any) => c && c.type,
  );
  if (conditions.length === 0) {
    return { tagType: 'info', text: '未知' };
  }
  const isFalse = (type: string) =>
    conditions.some((c: any) => c.type === type && c.status === 'False');
  const isUnknown = (type: string) =>
    conditions.some((c: any) => c.type === type && c.status === 'Unknown');
  if (isFalse('AbleToScale') || isFalse('ScalingActive')) {
    return { tagType: 'danger', text: '异常' };
  }
  if (isUnknown('AbleToScale') || isUnknown('ScalingActive')) {
    return { tagType: 'warning', text: '状态待确认' };
  }
  const limited = conditions.find(
    (c: any) => c.type === 'ScalingLimited' && c.status === 'True',
  );
  if (limited) {
    return limited.reason === 'TooFewReplicas'
      ? { tagType: 'info', text: '已缩到下限' }
      : { tagType: 'info', text: '已达副本上限' };
  }
  return { tagType: 'success', text: '正常' };
}

/**
 * CRD 状态（原版 CrdExpandedRow 的等级 → 标签）：
 *   · Established=True ⇒ 正常（已建立，success）
 *   · Terminating=True ⇒ 终止中（warning）
 *   · Established=False ⇒ 未建立（danger）
 *   · 没有条件 ⇒ 无状态条件（info）
 */
export function crdStatusOf(obj: any): CellTag {
  const conditions = obj?.status?.conditions ?? [];
  const established = conditions.find((c: any) => c?.type === 'Established');
  const terminating = conditions.find((c: any) => c?.type === 'Terminating');
  if (established?.status === 'True') {
    return { tagType: 'success', text: '已建立' };
  }
  if (terminating?.status === 'True') {
    return { tagType: 'warning', text: '终止中' };
  }
  if (established) {
    return { tagType: 'danger', text: '未建立' };
  }
  return { tagType: 'info', text: '无状态条件' };
}

/**
 * Secret 类型（原版 Secrets 列表页）：
 *   · 已知类型 ⇒ 深色标签 + 中文标签名；
 *   · 未知类型 ⇒ 浅色标签显示 **i18n key 原文**「typeUnknown」+ 右侧原始类型文本。
 *
 * ⚠️ 「typeUnknown」是原版自己的兜底写法（传的是 labelKey 而不是翻译结果），
 *    复刻要一致就得照抄这个 key 文本。
 */
export interface SecretTypeCell extends CellTag {
  /** 已知类型的中文标签名（未知类型为空）。 */
  label: string;
  /** 原始 type 字段（未知类型时原版会把它并排显示）。 */
  raw: string;
  /** 是否未知类型（决定是否并排显示原始类型）。 */
  unknown: boolean;
}

const SECRET_TYPE_KINDS: Record<string, { label: string; tagType: TagType }> = {
  // ⚠️ 类型串必须逐字对齐原版（SecretPreviewRow-CH590_lW.js 的 te()）：
  //   Opaque（首字母大写）/ bootstrap.kubernetes.io/token（不是 kubernetes.io/bootstrap-token）。
  'kubernetes.io/service-account-token': {
    label: 'Service Account Token',
    tagType: 'primary',
  },
  'kubernetes.io/dockerconfigjson': {
    label: '镜像仓库凭证',
    tagType: 'warning',
  },
  'kubernetes.io/ssh-auth': { label: 'SSH 认证', tagType: 'success' },
  'kubernetes.io/basic-auth': { label: '基本认证', tagType: 'warning' },
  'bootstrap.kubernetes.io/token': {
    label: 'Bootstrap Token',
    tagType: 'primary',
  },
  'kubernetes.io/tls': { label: 'TLS', tagType: 'success' },
  Opaque: { label: 'Opaque', tagType: 'info' },
};

export function secretTypeOf(obj: any): SecretTypeCell {
  const raw = String(obj?.type ?? '');
  const hit = SECRET_TYPE_KINDS[raw];
  if (hit) {
    return {
      label: hit.label,
      raw,
      tagType: hit.tagType,
      text: hit.label,
      unknown: false,
    };
  }
  return {
    label: 'typeUnknown',
    raw,
    tagType: 'info',
    text: 'typeUnknown',
    unknown: true,
  };
}

/**
 * NetworkPolicy 策略类型（原版列表页）：
 *   · Ingress+Egress ⇒ 双向（primary）
 *   · 仅 Ingress ⇒ 入站（primary）
 *   · 仅 Egress ⇒ 出站（warning）
 *   · 没有 ⇒ 「-」
 */
export function networkPolicyTypeOf(obj: any): CellTag {
  const types = obj?.spec?.policyTypes ?? [];
  const hasIngress = types.includes('Ingress');
  const hasEgress = types.includes('Egress');
  if (hasIngress && hasEgress) {
    return { tagType: 'primary', text: '双向' };
  }
  if (hasIngress) {
    return { tagType: 'primary', text: '入站' };
  }
  if (hasEgress) {
    return { tagType: 'warning', text: '出站' };
  }
  return { tagType: 'info', text: '-' };
}

/**
 * PVC 状态标签（原版 PVC 列表页）：Bound ⇒ 已绑定（success 深色）、
 * Pending ⇒ 等待中（warning 深色）、Lost ⇒ 已丢失（danger 深色），其余按原文。
 */
export function pvcPhaseOf(obj: any): CellTag {
  const phase = String(obj?.status?.phase ?? '');
  if (phase === 'Bound') {
    return { tagType: 'success', text: '已绑定' };
  }
  if (phase === 'Pending') {
    return { tagType: 'warning', text: '等待中' };
  }
  if (phase === 'Lost') {
    return { tagType: 'danger', text: '已丢失' };
  }
  return { tagType: 'info', text: phase || '-' };
}
