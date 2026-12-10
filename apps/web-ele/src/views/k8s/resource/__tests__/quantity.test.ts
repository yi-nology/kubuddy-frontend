import { describe, expect, it } from 'vitest';

import { parseQuantity } from '../quantity';

/** metrics-server 用量字段解析（原版用 BigNumber，这里等价换算）。 */
describe('quantity 解析', () => {
  it('cpu 用量：n / u / m / 无单位', () => {
    expect(parseQuantity('1279063977n')).toBeCloseTo(1.279_063_977, 6);
    // u = 微（1e-6）⇒ 349500000u = 349.5 核
    expect(parseQuantity('349500000u')).toBeCloseTo(349.5, 6);
    expect(parseQuantity('3495m')).toBeCloseTo(3.495, 6);
    expect(parseQuantity('3.5')).toBe(3.5);
  });

  it('内存：Ki / Mi / Gi / 字节', () => {
    expect(parseQuantity('2258168Ki')).toBe(2_258_168 * 1024);
    expect(parseQuantity('2Gi')).toBe(2 * 1024 ** 3);
    expect(parseQuantity('2258168000')).toBe(2_258_168_000);
  });

  it('无法解析时给 0', () => {
    expect(parseQuantity('')).toBe(0);
    expect(parseQuantity('abc')).toBe(0);
    expect(parseQuantity(undefined)).toBe(0);
    expect(parseQuantity(Number.NaN)).toBe(0);
  });
});
