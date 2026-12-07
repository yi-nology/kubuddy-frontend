import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 列表页脚的**两族空态文案**（2026-12-07 活体实测原版 :30895）。
 *
 *   直连族（k8sList）   → 「已加载 N 条」（**0 行也渲染**，如 CR 页 /k8s/cr/**）
 *   缓存族（kbCachedList）→ 「共 N 条 N条/页 1 前往 页」的 el-pagination（0 行同样渲染）
 *
 * 复刻此前的判据是 `totalRows > 0 && directList` ⇒ 直连族 0 行时掉进缓存族那支，
 * 渲染出「共 0 条 20条/页」，与原版的「已加载 0 条」不符。
 */
function src(rel: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const hit = join(dir, rel);
    if (existsSync(hit)) return readFileSync(hit, 'utf8');
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`找不到 ${rel}`);
}

const page = src('apps/web-ele/src/views/k8s/resource/index.vue');

describe('列表页脚空态', () => {
  it('直连族 0 行也渲染「已加载 N 条」', () => {
    expect(page).toContain('已加载');
    // 判据里不许再出现 totalRows > 0 的短路
    expect(page).not.toMatch(/v-if="totalRows > 0 && directList"/);
  });

  it('缓存族 0 行仍渲染 el-pagination', () => {
    expect(page).toContain('<el-pagination');
    expect(page).toContain('LIST_PAGE_SIZES');
  });
});
