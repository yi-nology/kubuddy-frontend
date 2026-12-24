import type { MenuNode } from '#/api/core/menu';

import { describe, expect, it } from 'vitest';

import { convertKubuddyMenu, resolveComponentPath } from '../menu-adapter';

/**
 * #71：后端 menu.go 的新增子路由 path 以资源名结尾（没有 /create 后缀），
 * 组件末段固定是 `/create/index`。resolveComponentPath 必须按组件末段识别，
 * 否则 38 类资源「从表单创建」会落到列表页。
 */
function node(over: Partial<MenuNode>): MenuNode {
  return {
    component: '/k8s/x/index',
    meta: { title: 'x' },
    name: 'n',
    path: '/x',
    ...over,
  };
}

describe('resolveComponentPath · 创建/编辑/详情子路由（#71）', () => {
  it('新增路由（path 以资源名结尾）按组件 /create/index 落到创建页', () => {
    expect(
      resolveComponentPath(
        '/k8s/api/secrets/create/index',
        '/k8s/:clusterId/api/:version/namespaces/:namespace/secrets',
      ),
    ).toBe('/k8s/resource/create');
  });

  it('详情路由 /view/index 落到详情页', () => {
    expect(
      resolveComponentPath(
        '/k8s/api/secrets/view/index',
        '/k8s/:clusterId/api/:version/namespaces/:namespace/secrets/:name',
      ),
    ).toBe('/k8s/resource/detail');
  });

  it('编辑路由 /edit/index 按 path 的 /edit 后缀落到编辑页', () => {
    expect(
      resolveComponentPath(
        '/k8s/api/secrets/edit/index',
        '/k8s/:clusterId/api/:version/namespaces/:namespace/secrets/:name/edit',
      ),
    ).toBe('/k8s/resource/edit');
  });

  it('可从编辑页新增（add 路由复用 /edit/index，path 无 :name/edit）落到创建页', () => {
    expect(
      resolveComponentPath(
        '/k8s/api/secrets/edit/index',
        '/k8s/:clusterId/api/:version/namespaces/:namespace/secrets',
      ),
    ).toBe('/k8s/resource/create');
  });

  it('列表路由仍落到列表页', () => {
    expect(
      resolveComponentPath('/k8s/api/secrets/index', '/k8s/api/secrets'),
    ).toBe('/k8s/resource/index');
  });
});

describe('convertKubuddyMenu · 详情路由 tab key（#87）', () => {
  it('详情路由 meta.fullPathKey=false（切页签只改 query 不重建组件）', () => {
    const routes = convertKubuddyMenu([
      node({
        children: [
          node({
            component: '/k8s/apps/deployments/view/index',
            meta: { isHide: true, title: 'Deployment 详情' },
            name: 'apps-deployments-view',
            path: '/k8s/:clusterId/apps/:version/namespaces/:namespace/deployments/:name',
          }),
        ],
        component: '/k8s/apps/deployments/index',
        name: 'apps-deployments',
        path: '/k8s/apps/deployments',
      }),
    ]);
    const detail = routes.find(
      (r) =>
        r.path ===
        '/k8s/:clusterId/apps/:version/namespaces/:namespace/deployments/:name',
    );
    expect(detail?.component).toBe('/k8s/resource/detail');
    expect((detail?.meta as Record<string, any>)?.fullPathKey).toBe(false);
  });
});

describe('convertKubuddyMenu · 菜单新增子路由落地（#71）', () => {
  it('secrets 列表页的新增子路由组件被改写为创建页', () => {
    const routes = convertKubuddyMenu([
      node({
        children: [
          node({
            component: '/k8s/api/secrets/create/index',
            meta: { isHide: true, title: '新增 Secret' },
            name: 'api-secrets-add',
            path: '/k8s/:clusterId/api/:version/namespaces/:namespace/secrets',
          }),
        ],
        component: '/k8s/api/secrets/index',
        name: 'api-secrets',
        path: '/k8s/api/secrets',
      }),
    ]);
    const add = routes.find(
      (r) =>
        r.path === '/k8s/:clusterId/api/:version/namespaces/:namespace/secrets',
    );
    expect(add?.component).toBe('/k8s/resource/create');
  });
});
