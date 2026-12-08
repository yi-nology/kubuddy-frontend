import { describe, expect, it } from 'vitest';

import { columnsOf } from '../columns';

/**
 * leases 列头 —— 2026-12-07 全量语义对拍实测（原版 :30895，`/k8s/coordination.k8s.io/leases`）：
 *   原版：`Holder Identity` / `Lease Duration (s)` / `Renew Time`（带空格与括号）
 *   复刻（修复前）：`HolderIdentity` / `LeaseDuration(s)` / `RenewTime`（驼峰、无空格）
 * 单元格内容两侧一致，只有列头文案不同 ⇒ 按逐字对齐修列头。
 */
describe('leases 列头', () => {
  const titles = columnsOf('leases').map((c) => c.title);

  it('与原版逐字一致（含空格与括号）', () => {
    expect(titles).toContain('Holder Identity');
    expect(titles).toContain('Lease Duration (s)');
    expect(titles).toContain('Renew Time');
  });

  it('不再出现驼峰形态', () => {
    expect(titles).not.toContain('HolderIdentity');
    expect(titles).not.toContain('LeaseDuration(s)');
    expect(titles).not.toContain('RenewTime');
  });
});
