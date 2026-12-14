import { describe, expect, it } from 'vitest';

import { shouldPrefetchNamespaces } from '../scope-prefetch';

/**
 * 范围树名称空间预载的取舍（2026-12-14 43 环境页面回归）。
 *
 * 43 环境 23 个集群里有 2 个「导入成功、凭据后来失效」（health=error）
 * ⇒ 每次打开列表页都白打一次 namespaces 请求 + 控制台一条 401。
 */
describe('shouldPrefetchNamespaces', () => {
  it('正常集群要预载', () => {
    expect(
      shouldPrefetchNamespaces({ id: 'a1', importable: true, name: 'k3s43' }),
    ).toBe(true);
  });

  it('导入失败（importable=false）不预载', () => {
    expect(
      shouldPrefetchNamespaces({ id: 'a1', importable: false, name: 'x' }),
    ).toBe(false);
  });

  it('导入成功但健康状态 error 不预载（本轮新增的守卫）', () => {
    expect(
      shouldPrefetchNamespaces({
        id: 'a1',
        importable: true,
        name: 'k8s-226-100',
        unhealthy: true,
      }),
    ).toBe(false);
  });

  it('状态缺失按可用处理（不误伤）', () => {
    expect(shouldPrefetchNamespaces({ id: 'a1', name: '未知状态' })).toBe(true);
  });

  it('没有 id 的项不预载（防打空请求）', () => {
    expect(shouldPrefetchNamespaces({ id: '', name: '空' })).toBe(false);
    expect(shouldPrefetchNamespaces(undefined)).toBe(false);
  });
});
