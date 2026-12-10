import { describe, expect, it } from 'vitest';

import { releasePagerConfig } from '../pager';

/**
 * `/helm/releases/list` 的页脚策略 —— 2026-12-10 在 43 上两侧实测（都 0 条）：
 *   · 原版：页脚**整个不渲染**（footers = []）
 *   · 复刻（修复前）：渲染 `.vxe-pager`「共 0 条记录 1」
 * ⇒ 0 行关闭分页器；有行时保持原档位（20 条/页，10·20·50·100）。
 */
describe('release 列表页脚', () => {
  it('0 行时不渲染页脚', () => {
    expect(releasePagerConfig(0).enabled).toBe(false);
  });

  it('有行时启用，且档位与原版一致', () => {
    const c = releasePagerConfig(3);
    expect(c.enabled).toBe(true);
    expect(c.pageSize).toBe(20);
    expect(c.pageSizes).toEqual([10, 20, 50, 100]);
  });

  it('负数/非法输入按 0 行处理', () => {
    expect(releasePagerConfig(-1).enabled).toBe(false);
    expect(releasePagerConfig(Number.NaN).enabled).toBe(false);
  });
});
