import { describe, expect, it } from 'vitest';

import { accessStateMeta, accessStateOf } from '../userAccessState';

/**
 * 账号可用性口径（F2 的推导实现）。
 *
 * 原版这一格由接口的 `status.accessState / accessStateDetail` 给；本仓接口没有，
 * 所以前端推导——边界是：**只有拿得到真实字段的态才给原因**，锁定态不编数字。
 */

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
  const dt = (v: unknown) => (v ? String(v) : '-');
  const date = (v: unknown) => String(v).slice(0, 10);

  it('健康态不给标签与原因（页面渲染 "-"）', () => {
    expect(accessStateMeta('enabled', null, dt, date)).toMatchObject({
      label: '',
      reason: '',
    });
  });

  it('锁定态用接口 detail 的三个值，文案与句号对齐原版', () => {
    const view = accessStateMeta(
      'locked',
      {
        failedAttempts: 5,
        lockUntil: '2026-12-08 10:36:30+08:00',
        maxAttempts: 5,
      },
      dt,
      date,
    );
    expect(view.label).toBe('已锁定');
    expect(view.tag).toBe('danger');
    expect(view.reason).toBe(
      '密码连续错误 5/5 次，账号锁定至 2026-12-08 10:36:30+08:00。',
    );
  });

  it('锁定态缺 detail 时只出标签（不编造数字）', () => {
    expect(accessStateMeta('locked', null, dt, date).reason).toBe('');
    expect(
      accessStateMeta('locked', { failedAttempts: 5 }, dt, date).reason,
    ).toBe('');
  });

  it('到期两态的原因用日期（截到天）并带句号', () => {
    const expired = accessStateMeta(
      'expired',
      { expiredAt: '2026-12-01 00:00:00+08:00' },
      dt,
      date,
    );
    expect(expired.reason).toBe(
      '账号有效期已于 2026-12-01 到期，用户无法登录。',
    );

    const pwd = accessStateMeta(
      'passwordExpired',
      { passwordExpiredAt: '2026-12-07 00:00:00+08:00' },
      dt,
      date,
    );
    expect(pwd.reason).toBe(
      '密码已于 2026-12-07 到期，用户需重置密码后才能登录。',
    );
  });
});
