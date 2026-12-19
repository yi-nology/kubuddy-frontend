import { describe, expect, it } from 'vitest';

import { classifyLoginFailure } from '../loginError';
import { loginTexts } from '../loginI18n';

/**
 * 登录失败分级（对齐原版 v4.3.7.3 `LoginForm-DMY80-QI.js` 的 catch 分支顺序）。
 *
 * 活体取证（43 上 kb-orig 30895，zh-CN）：
 *   · 不存在的用户名 + 错口令 ⇒ 401 ⇒ 表单内红字「用户名或密码错误，请重试」
 *     （不是 toast；12px / #f44656 / 居中 / 8px 上外边距）。
 */
const ZH = loginTexts('zh-CN');

describe('登录失败分级（原版 LoginForm 对齐）', () => {
  it('401 ⇒ 用户名或密码错误，请重试', () => {
    expect(
      classifyLoginFailure({ status: 401, data: { message: 'x' } }, ZH),
    ).toEqual({
      kind: 'message',
      text: '用户名或密码错误，请重试',
    });
  });

  it('403 / 429 / 5xx / 其它 分别给对应分级文案', () => {
    expect(classifyLoginFailure({ status: 403 }, ZH)).toEqual({
      kind: 'message',
      text: ZH.errorForbidden,
    });
    expect(classifyLoginFailure({ status: 429 }, ZH)).toEqual({
      kind: 'message',
      text: ZH.errorTooManyAttempts,
    });
    expect(classifyLoginFailure({ status: 500 }, ZH)).toEqual({
      kind: 'message',
      text: ZH.errorServer,
    });
    expect(classifyLoginFailure({ status: 418 }, ZH)).toEqual({
      kind: 'message',
      text: ZH.errorUnknown,
    });
    expect(classifyLoginFailure({}, ZH)).toEqual({
      kind: 'message',
      text: ZH.errorServer,
    });
  });

  it('400 有 message ⇒ 用 message 原文；无 message ⇒ errorBadRequest', () => {
    expect(
      classifyLoginFailure(
        { status: 400, data: { message: 'MFA 校验码必填' } },
        ZH,
      ),
    ).toEqual({
      kind: 'message',
      text: 'MFA 校验码必填',
    });
    expect(classifyLoginFailure({ status: 400, data: {} }, ZH)).toEqual({
      kind: 'message',
      text: ZH.errorBadRequest,
    });
  });

  it('data.mfaRequired ⇒ 走 MFA 分支（不当错误处理）', () => {
    expect(
      classifyLoginFailure(
        {
          status: 401,
          data: { data: { mfaRequired: true }, message: '需要 MFA' },
        },
        ZH,
      ),
    ).toEqual({
      kind: 'mfa',
      hint: '需要 MFA',
    });
  });

  it('data.mfaBindRequired ⇒ 跳 /profile/mfa', () => {
    expect(
      classifyLoginFailure(
        { status: 403, data: { data: { mfaBindRequired: true } } },
        ZH,
      ),
    ).toEqual({ kind: 'bind-mfa' });
  });

  it('账号状态优先于 HTTP 状态码（原版顺序）', () => {
    expect(
      classifyLoginFailure(
        { status: 401, data: { data: { accountLocked: true } } },
        ZH,
      ),
    ).toEqual({
      kind: 'message',
      text: ZH.errorAccountLocked,
    });
    expect(
      classifyLoginFailure(
        { status: 401, data: { data: { accessState: 'passwordExpired' } } },
        ZH,
      ),
    ).toEqual({
      kind: 'message',
      text: ZH.errorPasswordExpired,
    });
    expect(
      classifyLoginFailure(
        { status: 401, data: { data: { accessState: 'expired' } } },
        ZH,
      ),
    ).toEqual({
      kind: 'message',
      text: ZH.errorAccountExpired,
    });
    expect(
      classifyLoginFailure(
        { status: 401, data: { data: { accessState: 'disabled' } } },
        ZH,
      ),
    ).toEqual({
      kind: 'message',
      text: ZH.errorAccountDisabled,
    });
  });

  it('兼容裸 axios error 形状（error.response.status / error.response.data）', () => {
    expect(
      classifyLoginFailure(
        { response: { status: 401, data: { message: 'x' } } },
        ZH,
      ),
    ).toEqual({ kind: 'message', text: '用户名或密码错误，请重试' });
  });
});
