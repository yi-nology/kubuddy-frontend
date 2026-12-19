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

  it('单可见子项上提时继承父分组 order（防掉到侧栏末尾）', () => {
    const child = page('/p-rbac', '集群 RBAC');
    child.meta = { title: '集群 RBAC', level: 1 } as any;
    const parent = group('/g-order', '集群资源', [child]);
    parent.meta = { title: '集群资源', level: 0 } as any;
    const routes = convertKubuddyMenu([parent]);
    expect(routes.map((r) => r.path)).toEqual(['/p-rbac']);
    expect(routes[0]?.meta?.order).toBe(0);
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

describe('convertKubuddyMenu · 分组子路由顺序（参数路由沉底）', () => {
  /**
   * 回归背景（2026-12-14 43 环境页面回归实测）：
   *   /k8s/workload 这个分组的子路由前两个是隐藏的参数页
   *   （/k8s/:clusterId/.../pods/:name/log 与 /exec）。
   *   vben 会给「有 children 的分组路由」自动加 redirect = 第一个子路由
   *   ⇒ 跳到参数模板路径 ⇒ 浏览器把 :clusterId 当字面量段 ⇒ 前端拿
   *   clusterId=":clusterId" 发 GET /api/cluster.kubuddy.cn/v4/cluster/:clusterId ⇒ 404。
   *   ⇒ 转换后参数路由必须排在最后，自动 redirect 才落在真实页面上。
   */
  it('分组下带 :param 的子路由被排到最后', () => {
    const routes = convertKubuddyMenu([
      group('/k8s/workload', '工作负载', [
        page(
          '/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/log',
          '容器日志',
        ),
        page(
          '/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/exec',
          '容器终端',
        ),
        page('/k8s/apps/deployments', 'Deployment'),
        page('/k8s/api/pods', '容器组'),
      ]),
    ]);
    const paths = routes[0]?.children?.map((c) => c.path) ?? [];
    expect(paths).toEqual([
      '/k8s/apps/deployments',
      '/k8s/api/pods',
      '/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/log',
      '/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/exec',
    ]);
    // 首个子路由（= vben 自动 redirect 的落点）绝不能带路径参数
    expect(paths[0]).not.toContain(':');
  });

  it('全部子路由都是参数页时保持原顺序（不丢路由）', () => {
    const routes = convertKubuddyMenu([
      group('/g-param', '全参数分组', [page('/a/:x', 'A'), page('/b/:y', 'B')]),
    ]);
    expect(routes[0]?.children?.map((c) => c.path)).toEqual(['/a/:x', '/b/:y']);
  });

  it('可见的整屏页（资源全景图）保留在分组内并带 noBasicLayout', () => {
    const routes = convertKubuddyMenu([
      group('/ops-observability', '运维与可观测', [
        page('/k8s/resource-map', '资源全景图'),
        page('/events', '事件'),
      ]),
    ]);
    // 2026-12-19 对齐原版侧栏：资源全景图在「运维与可观测」分组内，不再提顶层
    expect(routes.find((r) => r.path === '/k8s/resource-map')).toBeUndefined();
    const groupRoute = routes.find((r) => r.path === '/ops-observability');
    expect(groupRoute?.children?.map((c) => c.path)).toEqual([
      '/k8s/resource-map',
      '/events',
    ]);
    const map = groupRoute?.children?.find(
      (c) => c.path === '/k8s/resource-map',
    );
    expect(map?.meta?.noBasicLayout).toBe(true);
  });

  it('隐藏的整屏页（终端/日志）仍提为顶层路由', () => {
    const routes = convertKubuddyMenu([
      group('/k8s/workload', '工作负载', [
        page('/k8s/apps/deployments', 'Deployment'),
        page(
          '/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/exec',
          '容器组终端',
          {
            component: '/k8s/api/pods/terminal/index',
            meta: { isFull: true, isHide: true, title: '容器组终端' },
          },
        ),
      ]),
    ]);
    const exec = routes.find(
      (r) =>
        r.path ===
        '/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/exec',
    );
    expect(exec?.meta?.noBasicLayout).toBe(true);
  });
});
