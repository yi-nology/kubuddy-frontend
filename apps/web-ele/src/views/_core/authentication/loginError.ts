/**
 * 登录失败分级提示（对齐原版 v4.3.7.3 `LoginForm-DMY80-QI.js` 的 catch 分支）。
 *
 * 原版行为（clean-room 实测：43 上 kb-orig 30895；源码是 `assets/js/LoginForm-DMY80-QI.js`）：
 *
 *   catch (e) 的分支顺序（逐字）：
 *     data.mfaRequired          ⇒ 显示 TOTP 输入框（不报错）
 *     data.mfaBindRequired      ⇒ 跳 /profile/mfa
 *     data.accountDisabled      ⇒ errorAccountDisabled
 *     data.accountLocked        ⇒ errorAccountLocked
 *     data.accessState==='passwordExpired' ⇒ errorPasswordExpired
 *     data.accessState==='disabled'        ⇒ errorAccountDisabled
 *     data.accessState==='expired'         ⇒ errorAccountExpired
 *     data.accessState==='locked'          ⇒ errorAccountLocked
 *     其它 ⇒ 按 HTTP 状态码（Ve）：
 *       { 400: errorBadRequest, 401: errorInvalidCredentials,
 *         403: errorForbidden, 429: errorTooManyAttempts }
 *         · 400 特殊：响应体 message 非空 ⇒ **用 message 原文**（否则 errorBadRequest）
 *         · 有表项 ⇒ 对应文案
 *         · 无表项：status >= 500 ⇒ errorServer；否则 errorUnknown
 *
 *   展示位置：**表单内最后一行**的 `div.login-error-message[data-testid="login-error-message"]`
 *   （不是 toast！）。原版实测（30895，zh-CN）：
 *     color: rgb(244, 70, 86) / font-size: 12px / margin: 8px 0 0 /
 *     text-align: center / 高 17px / 位于密码项之后、登录按钮之前。
 *     表现：输入不存在的用户名 + 错口令 ⇒ 「用户名或密码错误，请重试」。
 *
 * 复刻此前：用 `ElMessage.error(error.message)`（toast，文案是后端原文「用户名或密码错误」）
 * ⇒ 形态（内联 vs toast）与文案（分级文案 vs 后端原文）两侧都不同。
 */

/** 登录失败分级用到的文案（取自 loginI18n 的 LoginTexts）。 */
export interface LoginErrorTexts {
  errorAccountExpired: string;
  errorAccountDisabled: string;
  errorAccountLocked: string;
  errorBadRequest: string;
  errorForbidden: string;
  errorInvalidCredentials: string;
  errorPasswordExpired: string;
  errorServer: string;
  errorTooManyAttempts: string;
  errorUnknown: string;
}

/** 服务端分级字段（原版读 response.data.data.*）。 */
interface LoginFailureData {
  accessState?: string;
  accountDisabled?: boolean;
  accountLocked?: boolean;
  mfaBindRequired?: boolean;
  mfaRequired?: boolean;
}

/** 原版 Ue 表：HTTP 状态码 → 文案键。 */
const STATUS_KEY: Record<number, keyof LoginErrorTexts> = {
  400: 'errorBadRequest',
  401: 'errorInvalidCredentials',
  403: 'errorForbidden',
  429: 'errorTooManyAttempts',
};

/** 从任意错误对象里取「HTTP 状态码」与「响应体」。 */
function partsOf(error: any): {
  body: any;
  data: LoginFailureData;
  status?: number;
} {
  // 复刻端请求层把 HTTP 失败归一成 KubuddyHttpError：{ status, data(响应体), message }。
  // （原版是裸 axios error：error.response.status / error.response.data。）
  const status: number | undefined =
    typeof error?.status === 'number'
      ? error.status
      : typeof error?.response?.status === 'number'
        ? error.response.status
        : undefined;
  const body = error?.data ?? error?.response?.data ?? {};
  const data: LoginFailureData = (body?.data ?? {}) as LoginFailureData;
  return { body, data, status };
}

/** 登录失败要做的事：显示错误文案 / 显示 MFA 输入框 / 跳强制绑定 MFA。 */
export type LoginFailureOutcome =
  | { hint: string; kind: 'mfa' }
  | { kind: 'bind-mfa' }
  | { kind: 'message'; text: string };

/**
 * 按原版分支顺序判定登录失败的处理。
 *
 * @param error 请求层抛出的错误（KubuddyHttpError / 裸 axios error 都认）
 * @param t     当前语言的登录页文案
 */
export function classifyLoginFailure(
  error: any,
  t: LoginErrorTexts,
): LoginFailureOutcome {
  const { body, data, status } = partsOf(error);

  // ① MFA 挑战（原版：w.value=true, I.value = n.message || ''）
  if (data.mfaRequired) {
    return {
      kind: 'mfa',
      hint: typeof body?.message === 'string' ? body.message : '',
    };
  }
  // ② 强制绑定 MFA ⇒ 跳 /profile/mfa
  if (data.mfaBindRequired) {
    return { kind: 'bind-mfa' };
  }
  // ③ 分级状态（顺序与原版一致）
  if (data.accountDisabled)
    return { kind: 'message', text: t.errorAccountDisabled };
  if (data.accountLocked)
    return { kind: 'message', text: t.errorAccountLocked };
  if (data.accessState === 'passwordExpired') {
    return { kind: 'message', text: t.errorPasswordExpired };
  }
  if (data.accessState === 'disabled') {
    return { kind: 'message', text: t.errorAccountDisabled };
  }
  if (data.accessState === 'expired') {
    return { kind: 'message', text: t.errorAccountExpired };
  }
  if (data.accessState === 'locked') {
    return { kind: 'message', text: t.errorAccountLocked };
  }

  // ④ 按 HTTP 状态码
  if (typeof status !== 'number') {
    return { kind: 'message', text: t.errorServer };
  }
  const key = STATUS_KEY[status];
  if (key) {
    // 400 特殊：响应体 message 非空 ⇒ 用原文（原版 Me(s) ?? e(g)）
    if (key === 'errorBadRequest') {
      const msg = typeof body?.message === 'string' ? body.message.trim() : '';
      if (msg) return { kind: 'message', text: msg };
    }
    return { kind: 'message', text: t[key] };
  }
  if (status >= 500) return { kind: 'message', text: t.errorServer };
  return { kind: 'message', text: t.errorUnknown };
}
