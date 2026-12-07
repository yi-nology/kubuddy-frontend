import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { LIST_PAGE_SIZE, LIST_PAGE_SIZES } from '../listPageSize';

/**
 * 列表分页口径 —— 对齐 43 集群上活着的原版 Kuboard（v4.3.7.1）。
 *
 * 原版实测（2026-12-07，:30895，`/k8s/api/pods`）：
 *   请求 pageSize=20 / 分页器「共 167 条 20条/页 … 9」/ 表体 20 行；档位 10·20·50·100。
 *
 * 这些断言的**目的**是挡住「又改回 10」：2026-12-06 正是因为把复刻自身的请求
 * 当成原版的请求，把口径定成了 10（见 ../listPageSize.ts 顶部的踩坑记录）。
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

describe('列表分页口径', () => {
  it('每页条数 = 原版实测的 20', () => {
    expect(LIST_PAGE_SIZE).toBe(20);
  });

  it('分页档位与原版一致：10 / 20 / 50 / 100', () => {
    expect(LIST_PAGE_SIZES).toEqual([10, 20, 50, 100]);
    expect(LIST_PAGE_SIZES).toContain(LIST_PAGE_SIZE);
  });

  it('列表页用的是这个常量（页面里不得再写死条数）', () => {
    expect(source).toContain("from './listPageSize'");
    expect(source).toContain('const PAGE_SIZE = LIST_PAGE_SIZE;');
    expect(source).toContain('pageSizes: LIST_PAGE_SIZES');
    // 模板里自渲染的 el-pagination 也要用同一套档位
    expect(source).toContain(':page-sizes="LIST_PAGE_SIZES"');
    // 旧口径的残留：写死的 10 / [10, 20, 50]
    expect(source).not.toMatch(/pageSize:\s*10\b/);
    expect(source).not.toMatch(/pageSizes:\s*\[\s*10,\s*20,\s*50\s*\]/);
    expect(source).not.toContain(':page-sizes="[10, 20, 50]"');
  });
});
