import { describe, expect, it } from 'vitest';

import { resolveNamespaced } from '../helpers';

/**
 * 「名称空间」列 / namespaced 参数的判定 —— 2026-12-07 在 43 上逐条实测原版（:30895）：
 *
 * | 路由 | 原版 namespaced 参数 | 原版有「名称空间」列 |
 * | --- | --- | --- |
 * | gateway.networking.k8s.io/tcproutes | （空作用域未发请求） | 有 |
 * | gateway.networking.k8s.io/tlsroutes | （同上） | 有 |
 * | gateway.networking.k8s.io/udproutes | （同上） | 有 |
 * | snapshot.storage.k8s.io/volumesnapshots | （同上） | 有 |
 * | resource.k8s.io/resourceclaims | true | 有 |
 * | resource.k8s.io/resourceclaimtemplates | true | 有 |
 * | resource.k8s.io/resourceslices | **false** | **无** |
 * | resource.k8s.io/podschedulingreadiness | **false** | **无** |
 *
 * 这 8 条的 `resource-name-to-kind` 在**两侧都返回 400**（43 集群里没有这些 CRD）⇒
 * 「缺失即集群级」的通用规则会把这 6 条判错。原版是每资源一个页面组件、列集写死 ⇒ 只能逐条登记。
 */
describe('resolveNamespaced 的按资源特例', () => {
  /** 集群里查不到 kind 的通用前置：kindSettled=true、kindNamespaced=null、无 namespace 段。 */
  const unknownKind = {
    crScope: '' as const,
    isCrRoute: false,
    kindNamespaced: null,
    kindSettled: true,
    routeNamespace: '',
  };

  it('原版写死为命名空间级的 6 个资源 ⇒ true', () => {
    for (const key of [
      'gateway.networking.k8s.io/tcproutes',
      'gateway.networking.k8s.io/tlsroutes',
      'gateway.networking.k8s.io/udproutes',
      'resource.k8s.io/resourceclaims',
      'resource.k8s.io/resourceclaimtemplates',
      'snapshot.storage.k8s.io/volumesnapshots',
    ]) {
      expect(resolveNamespaced({ ...unknownKind, resourceKey: key })).toBe(
        true,
      );
    }
  });

  it('原版写死为集群级的 2 个资源仍为 false（别被特例表带偏）', () => {
    for (const key of [
      'resource.k8s.io/resourceslices',
      'resource.k8s.io/podschedulingreadiness',
    ]) {
      expect(resolveNamespaced({ ...unknownKind, resourceKey: key })).toBe(
        false,
      );
    }
  });

  it('集群给了明确答案时以集群为准（特例表只在查不到时生效）', () => {
    expect(
      resolveNamespaced({
        ...unknownKind,
        kindNamespaced: false,
        resourceKey: 'gateway.networking.k8s.io/tcproutes',
      }),
    ).toBe(false);
  });
});
