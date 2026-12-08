import { describe, expect, it } from 'vitest';

import {
  guessTimeZone,
  TIMEZONE_GROUPS,
  toRfc3339InZone,
  zoneOffsetMinutes,
} from '../timeRange';

describe('toRfc3339InZone', () => {
  it('东八区：墙上时间原样保留，偏移 +08:00', () => {
    expect(toRfc3339InZone('2026-12-09 10:00:00', 'Asia/Shanghai')).toBe(
      '2026-12-09T10:00:00.000+08:00',
    );
  });

  it('结束时间补 999 毫秒（原版 createTime[1] + ".999"）', () => {
    expect(toRfc3339InZone('2026-12-09 23:59:59', 'Asia/Shanghai', 999)).toBe(
      '2026-12-09T23:59:59.999+08:00',
    );
  });

  it('半小时偏移时区（印度 +05:30）', () => {
    expect(toRfc3339InZone('2026-12-09 10:00:00', 'Asia/Kolkata')).toBe(
      '2026-12-09T10:00:00.000+05:30',
    );
  });

  it('西五区（纽约冬令时 -05:00）', () => {
    expect(toRfc3339InZone('2026-01-15 08:30:00', 'America/New_York')).toBe(
      '2026-01-15T08:30:00.000-05:00',
    );
  });

  it('夏令时切换后偏移跟着变（纽约 7 月 -04:00）', () => {
    expect(toRfc3339InZone('2026-07-15 08:30:00', 'America/New_York')).toBe(
      '2026-07-15T08:30:00.000-04:00',
    );
  });

  it('UTC 时区给 +00:00', () => {
    expect(toRfc3339InZone('2026-12-09 00:00:00', 'UTC')).toBe(
      '2026-12-09T00:00:00.000+00:00',
    );
  });

  it('接受 T 分隔与自带毫秒', () => {
    expect(toRfc3339InZone('2026-12-09T10:00:00.250', 'Asia/Shanghai')).toBe(
      '2026-12-09T10:00:00.250+08:00',
    );
  });

  it('非法输入返回空串', () => {
    expect(toRfc3339InZone('not-a-date', 'Asia/Shanghai')).toBe('');
    expect(toRfc3339InZone('', 'Asia/Shanghai')).toBe('');
  });

  it('未知时区退回浏览器时区而不是抛错', () => {
    const out = toRfc3339InZone('2026-12-09 10:00:00', 'Not/AZone');
    expect(out.startsWith('2026-12-09T10:00:00.000')).toBe(true);
    expect(['+', '-']).toContain(out.charAt(23));
    expect(out.length).toBe(29);
  });
});

describe('zoneOffsetMinutes', () => {
  it('上海恒为 +480', () => {
    expect(zoneOffsetMinutes(Date.UTC(2026, 11, 9, 2, 0, 0), 'Asia/Shanghai')).toBe(
      480,
    );
  });

  it('纽约冬令时 -300、夏令时 -240', () => {
    expect(zoneOffsetMinutes(Date.UTC(2026, 0, 15, 12), 'America/New_York')).toBe(
      -300,
    );
    expect(zoneOffsetMinutes(Date.UTC(2026, 6, 15, 12), 'America/New_York')).toBe(
      -240,
    );
  });
});

describe('时区选项', () => {
  it('5 组 39 项，与原版 KbTimeZonePicker 一致', () => {
    expect(TIMEZONE_GROUPS.map((g) => g.label)).toEqual([
      '亚洲',
      '欧洲',
      '美洲',
      '大洋洲',
      '其他',
    ]);
    const total = TIMEZONE_GROUPS.reduce((n, g) => n + g.timezones.length, 0);
    expect(total).toBe(39);
  });

  it('每项都带偏移文案与 IANA 值', () => {
    for (const group of TIMEZONE_GROUPS) {
      for (const tz of group.timezones) {
        // IANA 时区名至少两段（Area/Location），且只含字母数字下划线与斜杠
        expect(tz.value.split('/').length).toBeGreaterThanOrEqual(2);
        expect(tz.value).not.toMatch(/\s/);
        // 偏移文案形如 UTC+08:00 / UTC-05:00 / UTC+05:30
        expect(tz.offset.startsWith('UTC')).toBe(true);
        expect(tz.offset.length).toBe(9);
        expect(['+', '-']).toContain(tz.offset.charAt(3));
        expect(tz.label.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('guessTimeZone', () => {
  it('返回非空时区名', () => {
    expect(guessTimeZone().length).toBeGreaterThan(0);
  });
});
