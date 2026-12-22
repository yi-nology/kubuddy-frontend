import { createMemoryHistory, createRouter } from 'vue-router';

import { describe, expect, it } from 'vitest';

import { resolveLoginRedirect } from '../oidc';

describe('登录后跳转', () => {
  const home = '/home/index';
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { component: {}, name: 'FallbackNotFound', path: '/:pathMatch(.*)*' },
    ],
  });

  it('注册动态菜单后，资源路径、参数和锚点完整保留', () => {
    const raw = '/k8s/api/pods?q=a%26b%3Dc#details';
    expect(resolveLoginRedirect(router, raw, home)).toEqual({
      fallback: true,
      path: home,
    });
    router.addRoute({ component: {}, path: '/k8s/api/pods' });
    expect(resolveLoginRedirect(router, raw, home)).toEqual({
      fallback: false,
      path: raw,
    });
    expect(resolveLoginRedirect(router, '/not-allowed', home)).toEqual({
      fallback: true,
      path: home,
    });
  });

  it.each([
    '//host',
    String.raw`/\host`,
    '/login?to=x',
    '/login/oidc-callback',
    'https://host',
    ['/#'],
  ])('忽略无效或循环目标 %s', (value) => {
    expect(resolveLoginRedirect(router, value, home)).toEqual({
      fallback: false,
      path: home,
    });
  });
});
