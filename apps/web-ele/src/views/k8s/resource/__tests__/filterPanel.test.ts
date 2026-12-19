import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 列表页筛选卡的**默认展开态** —— 2026-12-07 干净会话实测活体原版（:30895，`/k8s/api/pods`）：
 *   · `.table-search` computed display = **block**（可见）；
 *   · 表单标签「名称」「创建时间」可见；
 *   · 「查询 / 重置 / 展开」三颗按钮在 `.table-search form > div.operation` 内、常驻可见。
 *
 * 复刻此前默认折叠 ⇒ 三颗按钮全藏，「查询/重置」在原版 170 个页面上都有、复刻全缺。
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

describe('筛选卡默认展开', () => {
  it('默认展开（filterOpen 初值 true）', () => {
    expect(page).toMatch(/const filterOpen = ref\(true\)/);
    expect(page).not.toMatch(/const filterOpen = ref\(false\)/);
  });

  it('查询 / 重置 仍在筛选卡的 operation 区（与原版 DOM 同构）', () => {
    expect(page).toContain('<div class="operation" :style="{ order: 99 }">');
    const operation = page.slice(
      page.indexOf('<div class="operation" :style="{ order: 99 }">'),
    );
    // 「查询」按钮走 onSearch（= 写地址栏 + 重新取数，对齐原版：点「查询」才写 query）；
    // 圆形「刷新」按钮仍走 reload（不动地址栏）。
    expect(operation).toMatch(/@click="onSearch"[\s\S]{0,200}查询/);
    expect(operation).toMatch(/@click="onReset"[\s\S]{0,200}重置/);
  });
});
