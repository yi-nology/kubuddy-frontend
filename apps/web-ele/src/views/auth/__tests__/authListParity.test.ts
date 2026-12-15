import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  baseMinWidth,
  pickAdaptiveColumns,
} from '../../../components/auth-adaptive-columns';
import { formatAuthTime } from '../time';

/**
 * auth 三页（用户 / 用户组 / 角色）对齐 2026-12-05 重建后的活体原版（v4.3.7.1）。
 *
 * 取证（2026-12-14 现网原版，1920×1080，冻结口径 r15 采集；旧取证 2026-12-07 另见下方取证）：
 *   · /auth/roles  表头：编号|名称|描述|作用域类型|状态|规则数|创建时间|**更新时间**|操作
 *     （原版产物 index-BsoWGqav.js 逐字：{prop:"metadata.updateTime",label:o("updateTime"),width:160,isShow:!1,sortable:"custom",sortKey:"updateTime"}）
 *   · /auth/groups 表头：编号|名称|描述|状态|创建时间|**更新时间**|操作
 *   · /auth/users  表头：来源|编号|用户名|姓名|邮箱|用户状态|MFA|创建时间|操作
 *   · 分页器：div.el-pagination.is-background，文案「共 6 条 20条/页 1 前往 页」
 *   · 时间戳渲染：「2026-12-07 16:14:20+08:00」（两侧 API 都返回 ISO-8601 带毫秒 ⇒ 差在前端）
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

const rolesVue = src('apps/web-ele/src/views/auth/roles/index.vue');
const groupsVue = src('apps/web-ele/src/views/auth/groups/index.vue');
const listPage = src('apps/web-ele/src/components/AuthListPage.vue');

describe('auth 列表页的活体原版口径', () => {
  it('时间戳按原版格式渲染（空格分隔、秒精度、无毫秒）', () => {
    expect(formatAuthTime('2026-12-07T16:14:20.319+08:00')).toBe(
      '2026-12-07 16:14:20+08:00',
    );
    expect(formatAuthTime('')).toBe('--');
    expect(formatAuthTime(null)).toBe('--');
    expect(formatAuthTime(undefined)).toBe('--');
  });

  it('自适应列按原版 columnBudget 预算显隐（角色 1440 隐藏 / 1600 显示）', () => {
    const roleCols = [
      { adaptive: true, field: 'updatedAt', width: 160 },
      { field: 'uid', width: 140 },
      { field: 'name' },
      { field: 'description' },
      { field: 'scopeType', width: 120 },
      { field: 'status', width: 110 },
      { field: 'ruleCount', width: 80 },
      { field: 'createdAt', width: 190 },
    ];
    const roleFixed = 70 + 48 + 240;
    expect(baseMinWidth(roleCols, roleFixed)).toBe(998);
    expect(pickAdaptiveColumns(roleCols, 1147, roleFixed)).toEqual([]);
    expect(pickAdaptiveColumns(roleCols, 1157, roleFixed)).toEqual([]);
    expect(pickAdaptiveColumns(roleCols, 1158, roleFixed)).toEqual([
      'updatedAt',
    ]);
    expect(pickAdaptiveColumns(roleCols, 1307, roleFixed)).toEqual([
      'updatedAt',
    ]);

    const groupCols = [
      { adaptive: true, field: 'updatedAt', width: 160 },
      { field: 'uid', width: 140 },
      { field: 'name' },
      { field: 'description' },
      { field: 'status' },
      { field: 'createdAt', width: 190 },
    ];
    const groupFixed = 70 + 48 + 330;
    expect(baseMinWidth(groupCols, groupFixed)).toBe(778);
    expect(pickAdaptiveColumns(groupCols, 987, groupFixed)).toEqual([
      'updatedAt',
    ]);
    expect(pickAdaptiveColumns(groupCols, 1147, groupFixed)).toEqual([
      'updatedAt',
    ]);
    expect(pickAdaptiveColumns(groupCols, 937, groupFixed)).toEqual([]);
  });

  it('角色/用户组「更新时间」列是自适应可选列', () => {
    expect(rolesVue).toContain("adaptive: true, field: 'updatedAt'");
    expect(groupsVue).toContain("adaptive: true, field: 'updatedAt'");
    expect(listPage).toContain('pickAdaptiveColumns');
  });

  it('角色列表**有**「更新时间」列（与用户组一致）', () => {
    // 取证：原版产物 index-BsoWGqav.js 的角色列表列定义里有 metadata.updateTime 列；
    // 现网活体（2026-12-14，1920×1080，四视口）原版表头也含「更新时间」。
    // 旧判据（2026-12-07 一次采集）说原版没有该列 ⇒ 已被上述两条证据取代。
    expect(rolesVue).toContain("title: '更新时间'");
    expect(groupsVue).toContain("title: '更新时间'");
  });

  it('三个列表页都用格式化后的时间戳（不再直接显示原始 ISO 串）', () => {
    for (const code of [rolesVue, groupsVue]) {
      expect(code).toContain('formatAuthTime(meta.createTime)');
      expect(code).not.toContain('createdAt: dash(meta.createTime)');
    }
  });

  it('行内动作包在 .kb-op-actions 里，元素形态为 el-button link（C6）', () => {
    for (const file of [
      'apps/web-ele/src/views/auth/users/index.vue',
      'apps/web-ele/src/views/auth/groups/index.vue',
      'apps/web-ele/src/views/auth/roles/index.vue',
    ]) {
      const code = src(file);
      expect(code).toContain('<div class="kb-op-actions">');
      // 原版动作是 button.el-button.is-link ⇒ 复刻统一走 KbRowAction。
      expect(code).toContain('KbRowAction');
      // 间距由 EP 的 .el-button + .el-button{margin-left:12px} 承担 ⇒ 容器不设 column-gap。
      expect(code).not.toContain('column-gap: 12px;');
      expect(code).not.toContain('margin-right: 10px;');
    }
  });

  it('表格渲染后补 vxe 可访问性标签（C1 行展开 / C2 表头排序）', () => {
    expect(listPage).toContain("from '#/utils/vxe-a11y';");
    expect(listPage).toContain('patchVxeA11y(root)');
    // 展开态变化时也要重打（vxe 的展开态在父级 .is--active 上）。
    expect(listPage).toContain('toggleRowExpand');
    // 排序控件换成原版同构的 button.caret-wrapper，并按页面三态刷新高亮。
    expect(listPage).toContain('watchSortStates');
    expect(listPage).toContain('function sortStates()');
  });

  it('分页器是 el-pagination（与原版同一组件与文案）', () => {
    expect(listPage).toContain('<el-pagination');
    expect(listPage).toContain(
      'layout="total, sizes, prev, pager, next, jumper"',
    );
    expect(listPage).toContain('enabled: false');
    expect(listPage).not.toContain('共 {{ total ?? 0 }} 条');
  });
});
