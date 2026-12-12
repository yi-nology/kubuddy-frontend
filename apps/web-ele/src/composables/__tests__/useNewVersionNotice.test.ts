import { describe, expect, it } from 'vitest';

// 只引零依赖的纯函数模块（composable 本身引 element-plus，其 CSS 在 node 环境下加载不了）
import { compareVersion, shouldPromptForVersion } from '../../utils/version';

describe('compareVersion', () => {
  it('按点分数字段比较', () => {
    expect(compareVersion('0.3.2', '0.3.1')).toBe(1);
    expect(compareVersion('0.3.1', '0.3.2')).toBe(-1);
    expect(compareVersion('0.3.1', '0.3.1')).toBe(0);
  });

  it('忽略 v 前缀与缺位', () => {
    expect(compareVersion('v1.2.0', '1.2.0')).toBe(0);
    expect(compareVersion('1.3', '1.2.9')).toBe(1);
    expect(compareVersion('1.2', '1.2.1')).toBe(-1);
  });
});

describe('shouldPromptForVersion', () => {
  it('比当前版本新且未忽略 ⇒ 提示', () => {
    expect(
      shouldPromptForVersion({
        current: '0.3.1',
        ignored: null,
        latest: '0.4.0',
      }),
    ).toBe(true);
  });

  it('不新于当前版本 ⇒ 不提示', () => {
    expect(
      shouldPromptForVersion({
        current: '0.3.1',
        ignored: null,
        latest: '0.3.1',
      }),
    ).toBe(false);
    expect(
      shouldPromptForVersion({
        current: '0.3.1',
        ignored: null,
        latest: '0.3.0',
      }),
    ).toBe(false);
  });

  it('已忽略该版本 ⇒ 不再提示', () => {
    expect(
      shouldPromptForVersion({
        current: '0.3.1',
        ignored: 'v0.4.0',
        latest: '0.4.0',
      }),
    ).toBe(false);
  });

  it('空版本号 ⇒ 不提示', () => {
    expect(
      shouldPromptForVersion({ current: '0.3.1', ignored: null, latest: '' }),
    ).toBe(false);
  });
});
