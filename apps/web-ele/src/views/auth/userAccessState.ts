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

/** 原版 `status.accessStateDetail`（非健康态才有）。 */
export interface AccessStateDetail {
  /** 锁定：已失败次数 / 上限 / 解锁时间。 */
  failedAttempts?: number;
  lockUntil?: null | string;
  maxAttempts?: number;
  /** 账号到期 / 密码到期的时点。 */
  expiredAt?: null | string;
  passwordExpiredAt?: null | string;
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

/** 日期时间格式（原版锁定时间显示到秒 + 时区偏移）。 */
export type FormatDateTime = (value: unknown) => string;
/** 日期格式（原版到期类原因只显示到天）。 */
export type FormatDate = (value: unknown) => string;

const fallbackDateTime: FormatDateTime = (v) => (v ? String(v) : '-');

/**
 * 状态 → 标签 / 原因。
 *
 * 文案与格式逐字对齐原版 `UserAccessStateCell`（含句号）：
 *   · 锁定：`密码连续错误 {failedAttempts}/{maxAttempts} 次，账号锁定至 {lockUntil}。`
 *     —— lockUntil 显示到秒（`YYYY-MM-DD HH:mm:ss+08:00`）
 *   · 账号到期：`账号有效期已于 {expiredAt} 到期，用户无法登录。`
 *   · 密码到期：`密码已于 {passwordExpiredAt} 到期，用户需重置密码后才能登录。`
 *     —— 这两个只显示到天（原版 i18n 的日期格式化）
 *
 * 格式化函数由调用方注入，便于单测；`detail` 缺失时降级为「只出标签」。
 */
export function accessStateMeta(
  state: AccessState,
  detail: AccessStateDetail | null | undefined,
  formatDateTime: FormatDateTime = fallbackDateTime,
  formatDate: FormatDate = formatDateTime,
): AccessStateView {
  switch (state) {
    case 'expired': {
      const at = detail?.expiredAt;
      return {
        label: '已到期',
        reason: at
          ? `账号有效期已于 ${formatDate(at)} 到期，用户无法登录。`
          : '',
        state,
        tag: 'warning',
      };
    }
    case 'locked': {
      const failed = detail?.failedAttempts ?? 0;
      const max = detail?.maxAttempts ?? 0;
      const until = detail?.lockUntil;
      return {
        label: '已锁定',
        reason: until
          ? `密码连续错误 ${failed}/${max} 次，账号锁定至 ${formatDateTime(until)}。`
          : '',
        state,
        tag: 'danger',
      };
    }
    case 'passwordExpired': {
      const at = detail?.passwordExpiredAt;
      return {
        label: '密码到期',
        reason: at
          ? `密码已于 ${formatDate(at)} 到期，用户需重置密码后才能登录。`
          : '',
        state,
        tag: 'warning',
      };
    }
    default: {
      return { label: '', reason: '', state: 'enabled', tag: 'success' };
    }
  }
}
