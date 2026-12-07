import { describe, expect, it } from 'vitest';

import { resolvePageCluster } from '../pageCluster';

/**
 * 「本页属于哪个集群」的取值优先级。
 *
 * 反例（2026-12-07 在 43 上实测到的复刻缺陷）：CR 路由没有集群段 ⇒ 集群级查询落到
 * 「当前集群」，而列表取数用的是作用域 ⇒ 分叉。表现是 CR 列表页整组额外列消失
 * （原版有 repo / workspace / appType / State 四列）。
 */
describe('resolvePageCluster', () => {
  it('路由段优先', () => {
    expect(
      resolvePageCluster({
        scopeClusterId: 'scope',
        storeClusterId: 'store',
        urlClusterId: 'url',
      }),
    ).toBe('url');
  });

  it('没有路由段时用作用域的集群（CR 路由就是这一档）', () => {
    expect(
      resolvePageCluster({
        scopeClusterId: 'a1nexfdjki68',
        storeClusterId: 'a2n424b05zpc',
        urlClusterId: '',
      }),
    ).toBe('a1nexfdjki68');
  });

  it('作用域也空时才回落全局当前集群', () => {
    expect(
      resolvePageCluster({
        scopeClusterId: '',
        storeClusterId: 'a2n424b05zpc',
      }),
    ).toBe('a2n424b05zpc');
  });

  it('全空给空串（由调用方决定是否 ensureClusterId）', () => {
    expect(resolvePageCluster({})).toBe('');
    expect(
      resolvePageCluster({ scopeClusterId: '   ', storeClusterId: '' }),
    ).toBe('');
  });

  it('去空白，别把空格当集群 id', () => {
    expect(
      resolvePageCluster({ scopeClusterId: ' k3s43 ', storeClusterId: 'x' }),
    ).toBe('k3s43');
  });
});
