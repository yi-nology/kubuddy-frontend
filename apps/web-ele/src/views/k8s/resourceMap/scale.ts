/**
 * 资源全景图 —— 伸缩（改副本数）的纯逻辑。
 *
 * 原版口径（`ScaleDialog-DzGSDxUM.js`）：没有专用 scale 端点，走
 * 「GET 整个对象 → 改 spec.replicas → PUT 回去」。这里把「对象要改成什么」
 * 抽成纯函数，网络部分留在页面里。
 *
 * ⚠️ **一处 1:1 复刻带来的已知无效行为**：原版对 DaemonSet 也提供「伸缩」并写
 * `spec.replicas`，但 DaemonSet 的 spec **没有 replicas 字段** ⇒ apiserver
 * 静默丢弃该字段，前端却提示成功。按用户要求 1:1 保留（见 RESOURCEMAP-DESIGN §1）。
 */

/** 可伸缩 Kind 的目标定位。 */
export interface ScaleTarget {
  /** apiGroup（core 组为空串）。 */
  apiGroup: string;
  /** apiVersion。 */
  apiVersion: string;
  /** 复数资源名。 */
  resource: string;
}

/**
 * Kind → 目标。
 *
 * 顺序与白名单对齐原版菜单：Deployment / StatefulSet / DaemonSet。
 * ReplicaSet 原版对话框里有映射（但 apiVersion 写成了 v1，真调用会 404），
 * 菜单从不给 ReplicaSet 伸缩 ⇒ 这里补上**正确**的 apps/v1 映射备查，
 * 不复刻那个明显写错的版本号。
 */
export const SCALE_TARGETS: Record<string, ScaleTarget> = {
  DaemonSet: {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    resource: 'daemonsets',
  },
  Deployment: {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    resource: 'deployments',
  },
  ReplicaSet: {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    resource: 'replicasets',
  },
  StatefulSet: {
    apiGroup: 'apps',
    apiVersion: 'apps/v1',
    resource: 'statefulsets',
  },
};

/** 该 Kind 是否支持「伸缩」菜单项（对齐原版：仅三类工作负载）。 */
export function canScale(kind: string): boolean {
  return (
    kind === 'DaemonSet' || kind === 'Deployment' || kind === 'StatefulSet'
  );
}

/** 当前副本数（缺省 1，对齐原版 `spec.replicas ?? 1`）。 */
export function currentReplicas(obj: any): number {
  const n = Number(obj?.spec?.replicas ?? 1);
  return Number.isFinite(n) ? n : 1;
}

/** 副本数上限（对齐原版 `max=999`）。 */
export const MAX_REPLICAS = 999;

/** 校验副本数：返回错误文案（null = 合法）。 */
export function validateReplicas(value: unknown): null | string {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return '副本数必须是整数';
  if (n < 0) return '副本数不能小于 0';
  if (n > MAX_REPLICAS) return `副本数不能大于 ${MAX_REPLICAS}`;
  return null;
}

/**
 * 生成要 PUT 回去的对象（**不改原对象**）。
 *
 * 原版是就地改 `obj.spec.replicas` 后 PUT；这里做浅拷贝，避免失败时把
 * 画布上那份 kubeObject 改脏（复刻端节点对象会被抽屉直接读）。
 */
export function applyScale(obj: any, replicas: number): any {
  return {
    ...obj,
    spec: { ...obj?.spec, replicas },
  };
}
