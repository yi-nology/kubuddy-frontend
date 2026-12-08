import { describe, expect, it } from 'vitest';

import { accessStateMeta, accessStateOf } from '../userAccessState';

/**
 * 账号可用性口径（F2 的推导实现）。
 *
 * 原版这一格由接口的 `status.accessState / accessStateDetail` 给；本仓接口没有，
 * 所以前端推导——边界是：**只有拿得到真实字段的态才给原因**，锁定态不编数字。
 */

const fmt = (v: unknown) => (v ? String(v) : '--');
const now = new Date('2026-12-08T00:00:00Z').getTime();

describe('accessStateOf', () => {
  it('无异常 ⇒ enabled', () => {
    expect(accessStateOf({}, now)).toBe('enabled');
    expect(
      accessStateOf(
        {
          passwordExpiryDate: '2027-01-01T00:00:00Z',
          userExpiryDate: '2027-01-01T00:00:00Z',
        },
        now,
      ),
    ).toBe('enabled');
  });

  it('锁定优先于到期', () => {
    expect(
      accessStateOf(
        {
          accountLocked: true,
          passwordExpiryDate: '2026-01-01T00:00:00Z',
          userExpiryDate: '2026-01-01T00:00:00Z',
        },
        now,
      ),
    ).toBe('locked');
  });

  it('账号到期 / 密码到期分别识别', () => {
    expect(accessStateOf({ userExpiryDate: '2026-12-01T00:00:00Z' }, now)).toBe(
      'expired',
    );
    expect(
      accessStateOf({ passwordExpiryDate: '2026-12-01T00:00:00Z' }, now),
    ).toBe('passwordExpired');
  });
});

describe('accessStateMeta', () => {
  it('健康态不给标签与原因（页面渲染 "-"）', () => {
    expect(accessStateMeta('enabled', {}, fmt)).toMatchObject({
      label: '',
      reason: '',
    });
  });

  it('锁定态只出标签，不编造失败次数与解锁时间', () => {
    const view = accessStateMeta('locked', { accountLocked: true }, fmt);
    expect(view.label).toBe('已锁定');
    expect(view.reason).toBe('');
    expect(view.tag).toBe('danger');
  });

  it('到期两态的原因只引用接口真给的日期', () => {
    const expired = accessStateMeta(
      'expired',
      { userExpiryDate: '2026-12-01T00:00:00Z' },
      fmt,
    );
    expect(expired.reason).toContain('2026-12-01T00:00:00Z');
    expect(expired.reason).toContain('用户无法登录');

    const pwd = accessStateMeta(
      'passwordExpired',
      { passwordExpiryDate: '2026-12-02T00:00:00Z' },
      fmt,
    );
    expect(pwd.reason).toContain('2026-12-02T00:00:00Z');
    expect(pwd.reason).toContain('重置密码');
  });
});
