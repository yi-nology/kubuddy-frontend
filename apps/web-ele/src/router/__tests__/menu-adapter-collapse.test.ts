import type { MenuNode } from '#/api/core/menu';

import { describe, expect, it } from 'vitest';

import { convertKubuddyMenu } from '../menu-adapter';

/**
 * B7：侧栏「只有一个可见子项的分组被该子项替换」。
 *
 * 原版口径（legacy kuboard-web/src/stores/menu.ts 的 collapse）：
 *   「集群资源」(仅可见子项「集群 RBAC」) ⇒ 顶层显示「集群 RBAC」；
 *   「名称空间」(4 个可见子项) 保持分组。
 */

/** 带 component 的页面节点。 */
function page(
  path: string,
  title: string,
  extra: Partial<MenuNode> = {},
): MenuNode {
  return {
    component: '/views/x',
    meta: { title },
    name: `n-${path}`,
    path,
    ...extra,
  };
}

/** 无 component 的分组节点。 */
function group(path: string, title: string, children: MenuNode[]): MenuNode {
  return { children, meta: { title }, name: `g-${path}`, path };
}

describe('convertKubuddyMenu · 单可见子项分组折叠（B7）', () => {
  it('单可见子项的分组被该子项替换', () => {
    const routes = convertKubuddyMenu([
      group('/g1', '集群资源', [page('/p1', '集群 RBAC')]),
    ]);
    expect(routes.map((r) => r.path)).toEqual(['/p1']);
    expect(routes[0]?.meta?.title).toBe('集群 RBAC');
    expect(routes[0]?.children).toBeUndefined();
  });

  it('多个可见子项的分组保持分组', () => {
    const routes = convertKubuddyMenu([
      group('/g2', '名称空间', [
        page('/p2', '命名空间'),
        page('/p3', '资源配额'),
      ]),
    ]);
    expect(routes).toHaveLength(1);
    expect(routes[0]?.path).toBe('/g2');
    expect(routes[0]?.children?.map((c) => c.path)).toEqual(['/p2', '/p3']);
  });

  it('单可见子项 + 隐藏子项：可见子项上提，隐藏子项同级保留', () => {
    const routes = convertKubuddyMenu([
      group('/g3', '分组', [
        page('/p4', '页面'),
        page('/p4/:name', '详情', { meta: { isHide: true, title: '详情' } }),
      ]),
    ]);
    expect(routes.map((r) => r.path)).toEqual(['/p4', '/p4/:name']);
    expect(routes[1]?.meta?.hideInMenu).toBe(true);
  });

  it('递归：嵌套的单可见子项分组也会折叠', () => {
    const routes = convertKubuddyMenu([
      group('/outer', '外层', [group('/inner', '内层', [page('/p5', '叶子')])]),
    ]);
    expect(routes.map((r) => r.path)).toEqual(['/p5']);
  });

  it('子项全部隐藏时保留分组', () => {
    const routes = convertKubuddyMenu([
      group('/g4', '空分组', [
        page('/p6', '隐藏页', { meta: { isHide: true, title: '隐藏页' } }),
      ]),
    ]);
    expect(routes.map((r) => r.path)).toEqual(['/g4']);
    expect(routes[0]?.children?.map((c) => c.path)).toEqual(['/p6']);
  });
});
