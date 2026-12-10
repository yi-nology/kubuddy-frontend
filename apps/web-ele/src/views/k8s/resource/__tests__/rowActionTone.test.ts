import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 行内动作的语义配色 —— 对齐原版。
 *
 * 取证（2026-12-07，原版活体 :30895，扫 170 个 /k8s 资源页抽「动作标签 → el-button 类型」）：
 *   删除 → danger（红）｜日志/终端、访问 → success（绿）｜YAML、编辑、创建副本、定制资源列表 → primary（蓝）
 *
 * 复刻此前把所有行内动作都渲染成主色蓝（删除也是蓝的）⇒ 与原版不符。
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

describe('行内动作配色', () => {
  // 2026-12-09：行内动作改为 KbRowAction（el-button link，原版元素形态），
  // 颜色语义由 el-button 的 type 承担 ⇒ 断言落在 type="..." 上。
  it('删除是 danger（红）', () => {
    expect(page).toMatch(/label="删除"[\s\S]{0,160}type="danger"/);
  });

  it('日志/终端 与 访问 是 success（绿）', () => {
    expect(page).toMatch(/label="访问"[\s\S]{0,160}type="success"/);
    expect(page).toMatch(/label="日志\/终端"[\s\S]{0,160}type="success"/);
  });

  it('动作统一走 KbRowAction（el-button link，元素形态对齐原版）', () => {
    expect(page).toContain(
      "import KbRowAction from '#/components/KbRowAction.vue';",
    );
    expect(page).toContain('<KbRowAction');
  });

  it('删除中的行按钮置灰并加删除线（原版 .kb-deleting-row 语义）', () => {
    expect(page).toContain('is-deleting');
    expect(page).toMatch(
      /\.is-deleting[\s\S]{0,160}text-decoration: line-through/,
    );
  });
});
