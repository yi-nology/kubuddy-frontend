import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 路由表面：活体原版（v4.3.7.1）的路由表里有显式 `/404`。
 *
 * 2026-12-07 全量对拍的「仅原版有」清单里**只有** `/404` 一条：复刻此前只有通配兜底
 * `/:path(.*)*`，行为等价但路由表少一条 ⇒ 补成显式路由。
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

const core = src('apps/web-ele/src/router/routes/core.ts');

describe('核心路由表面', () => {
  it('有显式 /404（不只靠通配兜底）', () => {
    expect(core).toMatch(/path: '\/404'/);
    expect(core).toMatch(/name: 'NotFound'/);
  });

  it('/403 与 /500 仍在（原版同样有）', () => {
    expect(core).toMatch(/path: '\/403'/);
    expect(core).toMatch(/path: '\/500'/);
  });

  it('通配兜底仍保留（未知路径仍落到 404 页）', () => {
    expect(core).toContain("path: '/:path(.*)*'");
  });
});
