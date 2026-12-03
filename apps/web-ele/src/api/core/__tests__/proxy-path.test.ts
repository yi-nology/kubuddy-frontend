import { describe, expect, it } from 'vitest';

import { buildProxyPath } from '../k8s-proxy';

/**
 * 端口代理转发路径的拼装。
 *
 * 缺陷背景（2026-12-03 页面级验收实测）：子路径为空时拼出 `…/proxy`，
 * 而转发路由只匹配 `…/proxy/…` ⇒ 请求落到静态兜底，返回 404
 * 「No static resource k8s-proxy/…/proxy」。原版对话框默认子路径是 `/`。
 */
describe('buildProxyPath', () => {
  const base = {
    cluster: 'c1',
    name: 'openresty',
    namespace: 'enjoydream',
    port: 80,
    protocol: 'http',
    resource: 'services',
  };

  it('子路径为空时保留尾斜杠', () => {
    expect(buildProxyPath({ ...base, path: '' })).toBe(
      '/k8s-proxy/c1/api/v1/namespaces/enjoydream/services/http:openresty:80/proxy/',
    );
    expect(buildProxyPath({ ...base, path: '/' })).toBe(
      '/k8s-proxy/c1/api/v1/namespaces/enjoydream/services/http:openresty:80/proxy/',
    );
  });

  it('子路径拼在 /proxy/ 之后，且不重复斜杠', () => {
    expect(buildProxyPath({ ...base, path: '/grafana/login' })).toBe(
      '/k8s-proxy/c1/api/v1/namespaces/enjoydream/services/http:openresty:80/proxy/grafana/login',
    );
    expect(buildProxyPath({ ...base, path: 'grafana/login' })).toBe(
      '/k8s-proxy/c1/api/v1/namespaces/enjoydream/services/http:openresty:80/proxy/grafana/login',
    );
  });
});
