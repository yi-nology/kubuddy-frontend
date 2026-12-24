import type { RouteResolverLike } from '../globalSearchTargets';

import { describe, expect, it } from 'vitest';

import { resolveHitTarget, resolveListPath } from '../globalSearchTargets';

function resolver(known: string[]): RouteResolverLike {
  return {
    resolve(path: string) {
      if (known.includes(path)) {
        return { matched: [{ path }], name: 'Known', path };
      }
      return {
        matched: [{ path: '/:pathMatch(.*)*' }],
        name: 'FallbackNotFound',
        path,
      };
    },
  };
}

const router = resolver([
  '/k8s/api/pods',
  '/k8s/apps/deployments',
  '/k8s/cr/monitoring.coreos.com/prometheuses',
  '/k8s/abc/apps/v1/namespaces/default/deployments/web',
]);

describe('globalSearchTargets（#88）', () => {
  it('有详情路由时跳详情', () => {
    const detail = '/k8s/abc/apps/v1/namespaces/default/deployments/web';
    expect(resolveHitTarget(router, detail, 'apps', 'deployments')).toBe(
      detail,
    );
  });

  it('无详情路由（events）时落列表页', () => {
    expect(
      resolveHitTarget(
        router,
        '/k8s/abc/api/v1/namespaces/default/events/x',
        'api',
        'pods',
      ),
    ).toBe('/k8s/api/pods');
  });

  it('cr 列表路径走 /k8s/cr/<group>/<resource>', () => {
    expect(
      resolveListPath(router, 'monitoring.coreos.com', 'prometheuses'),
    ).toBe('/k8s/cr/monitoring.coreos.com/prometheuses');
  });

  it('内建资源优先内建列表路径', () => {
    expect(resolveListPath(router, '', 'pods')).toBe('/k8s/api/pods');
    expect(resolveListPath(router, 'apps', 'deployments')).toBe(
      '/k8s/apps/deployments',
    );
  });

  it('都不命中时回落到内建形态', () => {
    const empty = resolver([]);
    expect(resolveListPath(empty, 'apps', 'deployments')).toBe(
      '/k8s/apps/deployments',
    );
  });
});
