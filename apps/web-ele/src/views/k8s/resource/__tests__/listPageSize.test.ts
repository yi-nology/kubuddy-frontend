import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { LIST_PAGE_SIZES, listPageSize } from '../listPageSize';

/**
 * 列表分页口径 —— 对齐原版的 `paginationSizeSource: "auto"`（按视口高度自动选档）。
 *
 * ⚠️ 历史：本文件原本断言「每页条数恒等于 20」，依据是 2026-12-07 在 43 集群的取证。
 *    2026-12-09 在 20 环境改窗口高度逐档重采原版（每档重新导航），证明**不是常量**：
 *
 *      innerHeight   557  707  757 │ 807  857  907  957 1007 1057 1257 1657
 *      每页条数       10   10   10 │  20   20   20   20   20   20   20   20
 *
 *    ⇒ 断言改为「逐点还原」：把上面这张表钉死，防止口径被改回固定值。
 */

/** 从仓库根往上找列表页源码（vitest 的 cwd 是仓库根，但别写死）。 */
function resolveIndexVue(): string {
  const rel = 'apps/web-ele/src/views/k8s/resource/index.vue';
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const hit = join(dir, rel);
    if (existsSync(hit)) return hit;
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('找不到 apps/web-ele/src/views/k8s/resource/index.vue');
}

const source = readFileSync(resolveIndexVue(), 'utf8');

/** 原版 20 环境实测表（视口高度 → 每页条数）。 */
const MEASURED: Array<[number, number]> = [
  [557, 10],
  [707, 10],
  [757, 10],
  [807, 20],
  [857, 20],
  [907, 20],
  [957, 20],
  [1007, 20],
  [1057, 20],
  [1257, 20],
  [1657, 20],
];

describe('列表分页口径', () => {
  it('每页条数按视口高度自动选档（逐点还原原版实测表）', () => {
    for (const [height, want] of MEASURED) {
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: height,
      });
      expect(listPageSize(), `innerHeight=${height}`).toBe(want);
    }
  });

  it('分页档位与原版一致：10 / 20 / 50 / 100，且默认值落在档位上', () => {
    expect(LIST_PAGE_SIZES).toEqual([10, 20, 50, 100]);
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 900,
    });
    expect(LIST_PAGE_SIZES).toContain(listPageSize());
  });

  it('列表页用的是这个函数（页面里不得再写死条数）', () => {
    expect(source).toContain("from './listPageSize'");
    expect(source).toContain('const PAGE_SIZE = listPageSize();');
    expect(source).toContain('pageSizes: LIST_PAGE_SIZES');
    // 模板里自渲染的 el-pagination 也要用同一套档位
    expect(source).toContain(':page-sizes="LIST_PAGE_SIZES"');
    // 旧口径的残留：写死的 10 / [10, 20, 50] / 固定常量
    expect(source).not.toMatch(/pageSize:\s*10\b/);
    expect(source).not.toMatch(/pageSizes:\s*\[\s*10,\s*20,\s*50\s*\]/);
    expect(source).not.toContain(':page-sizes="[10, 20, 50]"');
    // 注意 LIST_PAGE_SIZES 里含该子串 ⇒ 用负向前瞻只匹配独立标识符。
    expect(source).not.toMatch(/LIST_PAGE_SIZE(?!S)/);
  });
});
