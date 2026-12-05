import { describe, expect, it } from 'vitest';

import { resolveNamespaced } from '../helpers';

/**
 * `namespaced` 判据 —— 用例直接来自原版的**请求参数实测**（2026-12-05，差异 E）。
 *
 * 现场（prod-home，1 个集群）：四个 `resource.k8s.io` 页面在原版侧发出的
 * `cluster-cache` 请求参数分别是
 *
 *   pods                 namespaced=true      （集群里存在，namespaced）
 *   resourceclaims       namespaced=true      （集群里存在，namespaced）
 *   resourceslices       namespaced=false     （集群里存在，集群级）
 *   podschedulingreadiness namespaced=false   （**集群里不存在**）
 *
 * 而原版 login-menu 给这四个节点的 `auth.scopeType` **都是 namespace**
 * （本仓后端一致）⇒ 菜单口径无法解释最后一条，故判据必须让集群真相优先，
 * 缺失时落 false。这里把这条规则钉死，防止有人再把菜单口径挪回第一位。
 */
const base = {
  crScope: '' as const,
  isCrRoute: false,
  kindNamespaced: null,
  kindSettled: false,
  routeNamespace: '',
};

describe('resolveNamespaced · 集群真相优先（差异 E）', () => {
  it('pods：kind 说 namespaced ⇒ true', () => {
    expect(
      resolveNamespaced({ ...base, kindNamespaced: true, kindSettled: true }),
    ).toBe(true);
  });

  it('resourceclaims：kind 说 namespaced ⇒ true', () => {
    expect(
      resolveNamespaced({ ...base, kindNamespaced: true, kindSettled: true }),
    ).toBe(true);
  });

  it('resourceslices：kind 说集群级 ⇒ false', () => {
    expect(
      resolveNamespaced({ ...base, kindNamespaced: false, kindSettled: true }),
    ).toBe(false);
  });

  it('podschedulingreadiness：集群里没有该资源 ⇒ false，即使菜单写 namespace', () => {
    expect(
      resolveNamespaced({
        ...base,
        kindNamespaced: null,
        kindSettled: true,
        menuScopeType: 'namespace',
      }),
    ).toBe(false);
  });

  it('kind 真相压过菜单口径（两者冲突时以集群为准）', () => {
    expect(
      resolveNamespaced({
        ...base,
        kindNamespaced: false,
        kindSettled: true,
        menuScopeType: 'namespace',
      }),
    ).toBe(false);
    expect(
      resolveNamespaced({
        ...base,
        kindNamespaced: true,
        kindSettled: true,
        menuScopeType: 'cluster',
      }),
    ).toBe(true);
  });
});

describe('resolveNamespaced · kind 未落定时的兜底', () => {
  it('还没问过 ⇒ 菜单 scopeType 当乐观初值', () => {
    expect(resolveNamespaced({ ...base, menuScopeType: 'namespace' })).toBe(
      true,
    );
    expect(resolveNamespaced({ ...base, menuScopeType: 'cluster' })).toBe(
      false,
    );
  });

  it('问过但集群里没有 ⇒ 按路由形态兜底（族 B 的 namespace 段）', () => {
    // 族 B（/k8s/:clusterId/.../namespaces/:ns/<resource>）自带 namespace 段：
    // 即便 kind 查不到（资源不存在或这次询问失败），也不该掉成集群级。
    expect(
      resolveNamespaced({
        ...base,
        kindSettled: true,
        menuScopeType: 'cluster',
        routeNamespace: 'default',
      }),
    ).toBe(true);
  });

  it('既没 kind 也没菜单 ⇒ 看路由里的 namespace 段', () => {
    expect(resolveNamespaced({ ...base, routeNamespace: 'default' })).toBe(
      true,
    );
    expect(resolveNamespaced({ ...base, routeNamespace: '' })).toBe(false);
  });
});

describe('resolveNamespaced · CRD 作用域最优先', () => {
  it('CR 路由拿到 spec.scope ⇒ 以 CRD 为准（压过 kind 与菜单）', () => {
    expect(
      resolveNamespaced({
        ...base,
        crScope: 'Namespaced',
        isCrRoute: true,
        kindNamespaced: false,
        kindSettled: true,
        menuScopeType: 'cluster',
      }),
    ).toBe(true);
    expect(
      resolveNamespaced({
        ...base,
        crScope: 'Cluster',
        isCrRoute: true,
        kindNamespaced: true,
        kindSettled: true,
        menuScopeType: 'namespace',
      }),
    ).toBe(false);
  });

  it('CR 路由但 scope 还没取到 ⇒ 走普通优先级', () => {
    expect(
      resolveNamespaced({
        ...base,
        crScope: '',
        isCrRoute: true,
        kindNamespaced: true,
        kindSettled: true,
      }),
    ).toBe(true);
  });
});
