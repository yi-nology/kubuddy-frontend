import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 列表页 URL query 同步 —— 对齐原版 30895 实测（2026-12-19，43 双侧探针）。
 *
 * 原版实测结论：
 *   · 只有三样进 URL：`pageSize`（≠ 默认档时）、`name`（点「查询」）、
 *     `createTime`（点「查询」，`YYYY-MM-DD HH:mm:ss,YYYY-MM-DD HH:mm:ss`）；
 *   · 排序 / 页码 / 打字 / 清空输入框：不动地址栏；
 *   · 「重置」只清 name / createTime，pageSize 保留；
 *   · 圆形「刷新」按钮不动地址栏；
 *   · 深链带 query 打开 ⇒ 名称框、创建时间范围、每页条数都回填。
 *
 * 这里只钉「接线」：行为细节靠 43 双侧活体探针（/tmp/u1..u6_*.json）复核。
 */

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

describe('列表页 URL query 同步（对齐原版 30895 实测）', () => {
  it('用 history.replaceState 写地址栏（避免 router 改 query 导致整页重建）', () => {
    expect(source).toContain('function syncListQuery()');
    expect(source).toMatch(/window\.history\.replaceState\(/);
  });

  it('深链回填：name / createTime / pageSize 三个参数', () => {
    expect(source).toContain(
      'const keyword = ref(queryString(route.query.name))',
    );
    expect(source).toContain('route.query.createTime');
    expect(source).toContain('route.query.pageSize');
  });

  it('只有「查询」写地址栏；「刷新」仍是 reload（不动地址栏）', () => {
    expect(source).toMatch(
      /function onSearch\(\) \{[\s\S]{0,120}syncListQuery\(\);[\s\S]{0,80}loadItems\(true\);/,
    );
    // 查询按钮 / 名称框回车 都走 onSearch
    expect(source).toMatch(/@click="onSearch"[\s\S]{0,200}查询/);
    expect(source).toContain('@keyup.enter="onSearch"');
    // 圆形刷新按钮仍走 reload
    expect(source).toMatch(/title="刷新" @click="reload"/);
    // reload 自身不再写地址栏
    expect(source).toMatch(/function reload\(\) \{\s*loadItems\(true\);\s*\}/);
  });

  it('重置与每页条数变化也同步地址栏', () => {
    expect(source).toMatch(
      /function onReset\(\) \{[\s\S]*?syncListQuery\(\);[\s\S]{0,80}loadItems\(\);/,
    );
    expect(source).toMatch(
      /function onPageSizeChange\([\s\S]*?syncListQuery\(\);[\s\S]{0,80}loadItems\(\);/,
    );
  });

  it('pageSize 等于默认档时不写进 URL（原版选回 20 后 query 消失）', () => {
    expect(source).toContain(
      'if (pageSize.value !== PAGE_SIZE) query.pageSize',
    );
  });
});
