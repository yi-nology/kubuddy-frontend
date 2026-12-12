import { describe, expect, it } from 'vitest';

import { releasePagerConfig } from '../pager';

/**
 * `/helm/releases/list` 的页脚策略 —— 原版 `pagination:!1` ⇒ **恒不渲染**。
 *
 * 证据：原版产物 `index-V_Z4P82Z.js` 的 `pagination:!1`；
 * 2026-12-12 r11 现网复采：原版 pager total=-1 / pagerText 空，
 * 复刻（修复前）total=1 / "共 1 条记录 1"。
 */
describe('release 列表页脚', () => {
  it('0 行时不渲染页脚', () => {
    expect(releasePagerConfig(0).enabled).toBe(false);
  });

  it('有行时也**不**渲染（原版 pagination:!1）', () => {
    expect(releasePagerConfig(3).enabled).toBe(false);
    expect(releasePagerConfig(1).enabled).toBe(false);
  });

  it('负数/非法输入同样不渲染', () => {
    expect(releasePagerConfig(-1).enabled).toBe(false);
    expect(releasePagerConfig(Number.NaN).enabled).toBe(false);
  });
});
