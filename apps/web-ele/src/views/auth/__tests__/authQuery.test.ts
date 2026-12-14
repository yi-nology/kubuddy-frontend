import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  buildAuthQuery,
  buildAuthTimeRange,
  clampAuthPage,
  compactParams,
  resolveAuthTotal,
  toAuthTimeParam,
} from '../query';
import { formatAuthDate, formatAuthTime } from '../time';

/**
 * auth 三页的服务端分页 / 筛选口径（2026-12-08）。
 *
 * 修掉的两个真实缺陷：
 *   1. 分页是「一次拉 100 条再客户端切片」——记录数 > 100 时第 6 页之后是空页
 *      （页数却由服务端 total 算出来）。原版是服务端分页。
 *   2. 「创建时间」「用户组状态」「角色作用域类型」三个筛选只改了页面状态，
 *      没进请求参数 ⇒ 用户填了筛选仍拿到未筛选的列表。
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

describe('auth 查询参数', () => {
  it('时间参数用后端 authDateLayout 可解析的 ISO（毫秒 + Z）', () => {
    expect(toAuthTimeParam(new Date('2026-12-07T16:14:20.319+08:00'))).toBe(
      '2026-12-07T08:14:20.319Z',
    );
    expect(toAuthTimeParam('2026-12-07T16:14:20.319+08:00')).toBe(
      '2026-12-07T08:14:20.319Z',
    );
    expect(toAuthTimeParam('')).toBeUndefined();
    expect(toAuthTimeParam(null)).toBeUndefined();
    expect(toAuthTimeParam(undefined)).toBeUndefined();
    // 非法日期绝不能变成 "Invalid Date" 发出去（后端会 400）
    expect(toAuthTimeParam('not-a-date')).toBeUndefined();
  });

  it('创建时间范围只发填了的那一端', () => {
    const start = new Date('2026-12-01T00:00:00.000+08:00');
    const end = new Date('2026-12-07T23:59:59.000+08:00');
    expect(buildAuthTimeRange([start, end])).toEqual({
      endTime: '2026-12-07T15:59:59.000Z',
      startTime: '2026-11-30T16:00:00.000Z',
    });
    expect(buildAuthTimeRange([])).toEqual({});
    expect(buildAuthTimeRange(undefined)).toEqual({});
    expect(buildAuthTimeRange([null, end])).toEqual({
      endTime: '2026-12-07T15:59:59.000Z',
    });
  });

  it('空参数不发（后端按「参数是否存在」判分支）', () => {
    expect(
      compactParams({ name: '', pageNum: 1, pageSize: 20, status: undefined }),
    ).toEqual({ pageNum: 1, pageSize: 20 });
    expect(compactParams({ name: 'admin', uid: null })).toEqual({
      name: 'admin',
    });
  });

  it('翻页参数真的发出去（不是写死第 1 页）', () => {
    expect(
      buildAuthQuery(
        { name: '', status: 'enabled' },
        { pageNum: 2, pageSize: 50 },
      ),
    ).toEqual({ status: 'enabled', pageNum: 2, pageSize: 50 });
    expect(
      buildAuthQuery(
        { name: 'admin', ...buildAuthTimeRange([]) },
        { pageNum: 1, pageSize: 20 },
      ),
    ).toEqual({ name: 'admin', pageNum: 1, pageSize: 20 });
  });

  it('页码越界收敛到最后一页', () => {
    expect(clampAuthPage(6, 20, 100)).toBe(5);
    expect(clampAuthPage(9, 20, 41)).toBe(3);
    expect(clampAuthPage(3, 20, 41)).toBe(3);
    expect(clampAuthPage(1, 20, 0)).toBe(1);
    expect(clampAuthPage(0, 20, 41)).toBe(1);
  });

  it('服务端没给 total 时按「起始偏移 + 本页行数」兜底', () => {
    expect(resolveAuthTotal(198, 1, 20, 20)).toBe(198);
    expect(resolveAuthTotal(0, 1, 20, 0)).toBe(0);
    expect(resolveAuthTotal(undefined, 3, 20, 1)).toBe(41);
    expect(resolveAuthTotal(null, 1, 20, 7)).toBe(7);
  });
});

describe('三个列表页的接线', () => {
  const pages = [
    ['apps/web-ele/src/views/auth/users/index.vue', 'pageNum: pageNum.value'],
    ['apps/web-ele/src/views/auth/groups/index.vue', 'pageNum: pageNum.value'],
    ['apps/web-ele/src/views/auth/roles/index.vue', 'pageNum: pageNum.value'],
  ] as const;

  it('都走服务端分页（不再写死 pageNum:1 / pageSize:100）', () => {
    for (const [file] of pages) {
      const code = src(file);
      expect(code).toContain('pageSize: pageSize.value');
      expect(code).not.toContain('pageNum: 1');
      expect(code).not.toContain('pageSize: 100');
      expect(code).toContain('clampAuthPage(pageNum.value');
    }
  });

  it('创建时间范围都进了请求参数', () => {
    for (const [file] of pages) {
      expect(src(file)).toContain('...buildAuthTimeRange(createRange.value)');
    }
  });

  it('用户组状态 / 角色作用域类型不再空转', () => {
    expect(src('apps/web-ele/src/views/auth/groups/index.vue')).toContain(
      'status: status.value',
    );
    expect(src('apps/web-ele/src/views/auth/roles/index.vue')).toContain(
      'scopeType: scopeType.value',
    );
  });

  it('用户状态筛选只给后端认的枚举（not_login 会被 400）', () => {
    const users = src('apps/web-ele/src/views/auth/users/index.vue');
    expect(users).not.toContain('value="not_login"');
    expect(users).toContain('value="enabled"');
    expect(users).toContain('value="disabled"');
  });

  it('f1/f2/f3：用户行取值与原版同形（空邮箱、状态+可用性、MFA 图标）', () => {
    const users = src('apps/web-ele/src/views/auth/users/index.vue');
    // F1 邮箱不再补 "--"
    expect(users).toContain("email: spec.email ?? ''");
    expect(users).not.toContain('email: dash(spec.email)');
    // F2 状态 = 标签 + UserAccessStateCell 同形的 "-"
    expect(users).toContain('user-access-state');
    expect(users).toContain("row.accessState === 'enabled'");
    // F3 MFA = check/close 图标，不再输出 "N/A" 文本
    expect(users).toContain('name="check"');
    expect(users).toContain('name="close"');
    expect(users).not.toContain("'N/A'");
    // 原版：从未登录（无 lastLoginTime）⇒ 用户名后挂「未登录」warning 标签
    expect(users).toContain('neverLoggedIn: !st.lastLoginTime');
  });

  it('f4：工具栏是三个圆形图标按钮（refresh / operation / search），没有「列设置」文字按钮', () => {
    const listPage = src('apps/web-ele/src/components/AuthListPage.vue');
    for (const name of ['refresh', 'operation', 'search']) {
      expect(listPage).toContain(`<AuthIcon name="${name}" />`);
    }
    expect(listPage).toContain('kb-table-search-toggle');
    expect(listPage).not.toContain('>列设置</el-button>');
  });

  it('f5：过滤项用 el-form-item（标签落在 .el-form-item__label）', () => {
    for (const file of [
      'apps/web-ele/src/views/auth/users/index.vue',
      'apps/web-ele/src/views/auth/groups/index.vue',
      'apps/web-ele/src/views/auth/roles/index.vue',
    ]) {
      const code = src(file);
      // 日期区间项在原版占 **2 格**（search.span=2）⇒ 收起态下必藏在「展开」后；
      expect(code).toContain(
        '<el-form-item data-kb-span="2" label="创建时间">',
      );
      expect(code).not.toContain('<span class="fl">');
    }
  });

  it('展开块日期口径：用户失效日期/密码失效日期只到天，组/角色用原始 ISO', () => {
    // 原版展开块：失效日期 2099-12-31、密码失效日期 2027-03-08；组/角色时间带毫秒与时区
    expect(formatAuthDate('2099-12-31T00:00:00.000+08:00')).toBe('2099-12-31');
    expect(formatAuthDate('')).toBe('--');
    expect(formatAuthTime('2026-12-04T01:50:05.833+08:00')).toBe(
      '2026-12-04 01:50:05+08:00',
    );
    const groups = src('apps/web-ele/src/views/auth/groups/index.vue');
    const roles = src('apps/web-ele/src/views/auth/roles/index.vue');
    for (const code of [groups, roles]) {
      expect(code).toContain('rawCreate');
      expect(code).toContain('rawUpdate');
    }
    expect(roles).toContain('权限规则');
  });

  it('共用壳带「展开列」（原版 auth 三页都有，列数 11/9/10 才对齐）', () => {
    const listPage = src('apps/web-ele/src/components/AuthListPage.vue');
    expect(listPage).toContain("type: 'expand'");
    expect(listPage).toContain("slots: { content: 'expand' }");
    const users = src('apps/web-ele/src/views/auth/users/index.vue');
    expect(users).toContain('账号设置');
    expect(users).toContain('登录与安全');
  });

  it('共用壳不再做客户端切片', () => {
    const listPage = src('apps/web-ele/src/components/AuthListPage.vue');
    expect(listPage).not.toContain('pagedRows');
    expect(listPage).not.toContain('.slice(start');
    expect(listPage).toContain("emit('pageChange'");
  });
});
