import { describe, expect, it } from 'vitest';

import { resolveResourceContext } from '../helpers';

/**
 * 路由 ⇒ 资源定位信息。
 *
 * 三种形态的取段位置不同（见 helpers.resolveResourceContext 的注释）：
 *   族 A  `/k8s/{apiGroup|api}/{resource}`
 *   族 A′ `/k8s/cr/{apiGroup}/{resource}`（定制资源列表页，后端菜单按 CRD 展开成静态路径）
 *   族 B  `/k8s/:clusterId/{apiGroup}/{version}/…`
 *
 * 用例里的取值全部来自 43 环境 `login-menu` 的真实路径。
 */
function route(pattern: string, params: Record<string, string> = {}) {
  return { matched: [{ path: pattern }], params, path: pattern };
}

describe('resolveResourceContext', () => {
  it('族 A：核心组（/k8s/api/nodes）⇒ apiGroup 为空', () => {
    expect(resolveResourceContext(route('/k8s/api/nodes'))).toEqual({
      apiGroup: '',
      clusterId: '',
      namespace: '',
      resource: 'nodes',
      version: 'v1',
    });
  });

  it('族 A：命名组（/k8s/apps/deployments）⇒ 第 2 段就是组', () => {
    expect(resolveResourceContext(route('/k8s/apps/deployments'))).toEqual({
      apiGroup: 'apps',
      clusterId: '',
      namespace: '',
      resource: 'deployments',
      version: 'v1',
    });
  });

  it('族 A′：定制资源（/k8s/cr/{group}/{resource}）⇒ 跳过字面量 cr', () => {
    expect(
      resolveResourceContext(
        route('/k8s/cr/monitoring.coreos.com/prometheuses'),
      ),
    ).toEqual({
      apiGroup: 'monitoring.coreos.com',
      clusterId: '',
      namespace: '',
      resource: 'prometheuses',
      // CR 的版本不在路径里，只能由 resource-name-to-kind 的 preferredVersion 给
      version: '',
    });
  });

  it('族 B：集群级（/k8s/:clusterId/apps/:version/deployments）', () => {
    expect(
      resolveResourceContext(
        route('/k8s/:clusterId/apps/:version/deployments', {
          clusterId: 'a1nexfdjki68',
          version: 'v1',
        }),
      ),
    ).toEqual({
      apiGroup: 'apps',
      clusterId: 'a1nexfdjki68',
      namespace: '',
      resource: 'deployments',
      version: 'v1',
    });
  });

  it('族 B：命名空间级（…/namespaces/:namespace/pods）', () => {
    expect(
      resolveResourceContext(
        route('/k8s/:clusterId/api/:version/namespaces/:namespace/pods', {
          clusterId: 'a1nexfdjki68',
          namespace: 'kube-system',
          version: 'v1',
        }),
      ),
    ).toEqual({
      apiGroup: '',
      clusterId: 'a1nexfdjki68',
      namespace: 'kube-system',
      resource: 'pods',
      version: 'v1',
    });
  });
});
