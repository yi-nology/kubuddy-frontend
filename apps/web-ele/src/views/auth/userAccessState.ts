/**
 * 用户「账号可用性」口径（原版 `UserAccessStateCell` 的同位实现）。
 *
 * 原版这一格是 `status.accessState` + `status.accessStateDetail` **由接口给**；
 * 本仓 `/users` 没有这两个字段，只能拿 `accountLocked / userExpiryDate /
 * passwordExpiryDate` 推导状态。
 *
 * 两条硬规则：
 *   1. **健康态渲染 `-`**（与原版逐字一致，原版 `showHealthy=false` 时就是这一支）；
 *   2. **不编造原因**：锁定态需要的 `failedAttempts / maxAttempts / lockUntil`
 *      本仓接口没有（`passwordTryCount` 只是重置计数，语义不同）⇒ 锁定态只出标签、
 *      不出原因；到期/密码到期两态的原因只引用接口真给的日期。
 */

/** 可用性状态。 */
export type AccessState = 'enabled' | 'expired' | 'locked' | 'passwordExpired';

/** 推导所需的接口字段（都来自 `KubuddyUser`）。 */
export interface AccessStateInput {
  accountLocked?: boolean;
  passwordExpiryDate?: null | string;
  userExpiryDate?: null | string;
}

/** 渲染一行所需的口径。 */
export interface AccessStateView {
  /** 状态标签（健康态为空串，只渲染 `-`）。 */
  label: string;
  /** 原因文本（拿不到真实字段时为空串，不编）。 */
  reason: string;
  state: AccessState;
  /** 标签色。 */
  tag: 'danger' | 'info' | 'success' | 'warning';
}

const isPast = (value: null | string | undefined, now: number): boolean => {
  if (!value) return false;
  const t = new Date(String(value)).getTime();
  return Number.isFinite(t) && t < now;
};

/** 推导状态：锁定 > 账号到期 > 密码到期 > 健康。 */
export function accessStateOf(
  input: AccessStateInput,
  now: number = Date.now(),
): AccessState {
  if (input?.accountLocked === true) return 'locked';
  if (isPast(input?.userExpiryDate, now)) return 'expired';
  if (isPast(input?.passwordExpiryDate, now)) return 'passwordExpired';
  return 'enabled';
}

/**
 * 状态 → 标签 / 原因。
 *
 * `formatTime` 由调用方注入（页面用 `formatAuthTime`），便于单测。
 */
export function accessStateMeta(
  state: AccessState,
  input: AccessStateInput,
  formatTime: (value: unknown) => string,
): AccessStateView {
  switch (state) {
    case 'expired': {
      return {
        label: '已到期',
        reason: `账号有效期已于 ${formatTime(input?.userExpiryDate)} 到期，用户无法登录`,
        state,
        tag: 'warning',
      };
    }
    case 'locked': {
      // 原版原因是「密码连续错误 x/y 次，锁定至 z」——这三个数本仓接口都没有，
      // 不再用 passwordTryCount 冒充（它会显示成 x/x，纯属编造）。
      return { label: '已锁定', reason: '', state, tag: 'danger' };
    }
    case 'passwordExpired': {
      return {
        label: '密码到期',
        reason: `密码已于 ${formatTime(input?.passwordExpiryDate)} 到期，用户需重置密码后才能登录`,
        state,
        tag: 'warning',
      };
    }
    default: {
      return { label: '', reason: '', state: 'enabled', tag: 'success' };
    }
  }
}
