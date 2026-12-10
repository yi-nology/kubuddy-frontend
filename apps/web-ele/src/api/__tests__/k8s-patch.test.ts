import { describe, expect, it } from 'vitest';

import { k8sApiPath, mergePatchConfig } from '../core/k8s';

/**
 * PATCH 请求形状回归（两次实测踩坑都在这条路上）。
 *
 *   ① `request(url, config)` 的签名被写成 `request({url,...})` ⇒ 运行时把对象当 URL；
 *   ② PATCH 不带 patch 专用 Content-Type ⇒ apiserver 回 415，
 *      用户看到的现象是「点缩放按钮没反应」（页面渲染正常、点了不动）。
 */
describe('mergePatchConfig', () => {
  it('method=patch，且带 merge-patch Content-Type', () => {
    const config = mergePatchConfig({ spec: { replicas: 3 } });
    expect(config.method).toBe('patch');
    expect(config.headers['Content-Type']).toBe('application/merge-patch+json');
    expect(config.data).toEqual({ spec: { replicas: 3 } });
  });

  it('body 原样透传（不序列化、不包信封）', () => {
    const body = { metadata: { labels: { env: 'prod' } } };
    expect(mergePatchConfig(body).data).toBe(body);
  });
});

describe('k8sApiPath', () => {
  it('统一拼 /k8s-api/<clusterId><path>', () => {
    expect(
      k8sApiPath('cid', '/apis/apps/v1/namespaces/ns/deployments/d/scale'),
    ).toBe('/k8s-api/cid/apis/apps/v1/namespaces/ns/deployments/d/scale');
    expect(k8sApiPath('cid', '/api/v1/nodes')).toBe(
      '/k8s-api/cid/api/v1/nodes',
    );
  });
});
