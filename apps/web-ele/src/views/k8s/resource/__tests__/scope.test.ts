import { describe, expect, it } from 'vitest';

import {
  buildScopeQuery,
  countScopes,
  createScopeOf,
  firstScopeOf,
  hasScope,
  normalizeScopes,
  parseScopeQuery,
  scopeLabelOf,
} from '../scope';

/**
 * 范围模型 —— 用例逐条对应上游 `useInflight-CHkosOoA.js` 的 D()/ne()/se()/parseScopes
 * 与 `k8sList-BDZsbdvn.js` 的 request-api（空范围不发明细请求）。
 *
 * 关键反例都写在这里了：**空范围绝不能退化成「查当前集群」**，
 * 那会让首屏出现行数而原版是 0 行（2026-12-05 实测的根因）。
 */

describe('normalizeScopes / countScopes', () => {
  it('去掉被 cid/* 覆盖的 cid/ns', () => {
    expect(normalizeScopes(['a/*', 'a/default', 'b/x'])).toEqual([
      'a/*',
      'b/x',
    ]);
    expect(countScopes(['a/*', 'a/default', 'b/x'])).toBe(2);
  });

  it('去重与空项', () => {
    expect(normalizeScopes(['a/*', 'a/*', '', 'b/x', 'b/x'])).toEqual([
      'a/*',
      'b/x',
    ]);
    expect(countScopes([])).toBe(0);
  });
});

describe('firstScopeOf', () => {
  it('名称空间级：cid/ns ⇒ 两级', () => {
    expect(firstScopeOf(['a/default'], true)).toEqual({
      clusterId: 'a',
      namespace: 'default',
    });
  });

  it('集群级 cid/* ⇒ namespace 给 *', () => {
    expect(firstScopeOf(['a/*'], true)).toEqual({
      clusterId: 'a',
      namespace: '*',
    });
  });

  it('集群级资源上 cid/ns 退化成整集群（否则过滤条件匹配不到集群级对象）', () => {
    expect(firstScopeOf(['a/default'], false)).toEqual({
      clusterId: 'a',
      namespace: '*',
    });
  });

  it('空列表 ⇒ 空集群', () => {
    expect(firstScopeOf([], true)).toEqual({ clusterId: '', namespace: '*' });
  });
});

describe('parseScopeQuery', () => {
  it('逗号串 ⇒ 列表', () => {
    expect(parseScopeQuery('a/*,b/default', true)).toEqual([
      'a/*',
      'b/default',
    ]);
  });

  it('数组也认（同一个 query key 重复出现）', () => {
    expect(parseScopeQuery(['a/default', 'b/x'], true)).toEqual([
      'a/default',
      'b/x',
    ]);
  });

  it('集群级资源把 cid/ns 归一成 cid/*', () => {
    expect(parseScopeQuery('a/default', false)).toEqual(['a/*']);
  });

  it('空值 / undefined ⇒ 空列表', () => {
    expect(parseScopeQuery(undefined, true)).toEqual([]);
    expect(parseScopeQuery('', true)).toEqual([]);
  });
});

describe('hasScope', () => {
  it('多范围没勾任何项 ⇒ false（不发明细请求）', () => {
    expect(hasScope({ clusterId: '', mode: 'tree', scopes: [] })).toBe(false);
  });

  it('多范围勾了一项 ⇒ true', () => {
    expect(hasScope({ clusterId: '', mode: 'tree', scopes: ['a/*'] })).toBe(
      true,
    );
  });

  it('单范围没选集群 ⇒ false，即使多选桶里有值', () => {
    expect(hasScope({ clusterId: '', mode: 'search', scopes: ['a/*'] })).toBe(
      false,
    );
  });
});

describe('buildScopeQuery', () => {
  it('多范围空 ⇒ {}（不得带 clusterId 兜底）', () => {
    expect(
      buildScopeQuery({
        clusterId: 'a',
        mode: 'tree',
        namespace: '*',
        scopes: [],
      }),
    ).toEqual({});
  });

  it('多范围有勾选 ⇒ clusterIdNamespaces 逗号串', () => {
    expect(
      buildScopeQuery({
        clusterId: '',
        mode: 'tree',
        namespace: '*',
        scopes: ['a/*', 'a/x', 'b/y'],
      }),
    ).toEqual({ clusterIdNamespaces: 'a/*,b/y' });
  });

  it('单范围整集群 ⇒ clusterId', () => {
    expect(
      buildScopeQuery({
        clusterId: 'a',
        mode: 'search',
        namespace: '*',
        scopes: [],
      }),
    ).toEqual({ clusterId: 'a' });
  });

  it('单范围具体名称空间 ⇒ clusterIdNamespaces', () => {
    expect(
      buildScopeQuery({
        clusterId: 'a',
        mode: 'search',
        namespace: 'default',
        scopes: [],
      }),
    ).toEqual({ clusterIdNamespaces: 'a/default' });
  });

  it('单范围没选集群 ⇒ {}', () => {
    expect(
      buildScopeQuery({
        clusterId: '',
        mode: 'search',
        namespace: 'default',
        scopes: [],
      }),
    ).toEqual({});
  });
});

describe('scopeLabelOf', () => {
  it('名称空间级：集群 / 名称空间', () => {
    expect(
      scopeLabelOf(
        { clusterId: 'a', namespace: 'default' },
        () => 'home-k8s',
        true,
      ),
    ).toBe('home-k8s / default');
  });

  it('整集群在名称空间级上显示 *', () => {
    expect(
      scopeLabelOf({ clusterId: 'a', namespace: '*' }, () => 'home-k8s', true),
    ).toBe('home-k8s / *');
  });

  it('集群级资源只显示集群名', () => {
    expect(
      scopeLabelOf({ clusterId: 'a', namespace: '*' }, () => 'home-k8s', false),
    ).toBe('home-k8s');
  });
});

describe('createScopeOf（新增落点）', () => {
  const base = {
    clusterId: '',
    firstNamespaceOf: (cid: string) => (cid === 'a' ? 'alert-platform' : ''),
    mode: 'tree' as const,
    namespaced: true,
    namespace: '*',
    scopes: [] as string[],
    treeClusters: ['a', 'b'],
  };

  it('多范围空 ⇒ 树里第一个集群 + 它的第一个名称空间', () => {
    expect(createScopeOf(base)).toEqual({
      clusterId: 'a',
      namespace: 'alert-platform',
    });
  });

  it('多范围勾了名称空间 ⇒ 就用它', () => {
    expect(createScopeOf({ ...base, scopes: ['b/kube-system'] })).toEqual({
      clusterId: 'b',
      namespace: 'kube-system',
    });
  });

  it('多范围勾了整集群 ⇒ 退到该集群第一个名称空间', () => {
    expect(createScopeOf({ ...base, scopes: ['a/*'] })).toEqual({
      clusterId: 'a',
      namespace: 'alert-platform',
    });
  });

  it('集群级资源不做名称空间回退', () => {
    expect(
      createScopeOf({ ...base, namespaced: false, scopes: ['a/*'] }),
    ).toEqual({ clusterId: 'a', namespace: '*' });
  });

  it('单范围直接用两个下拉', () => {
    expect(
      createScopeOf({
        ...base,
        clusterId: 'b',
        mode: 'search',
        namespace: 'default',
        scopes: ['a/*'],
      }),
    ).toEqual({ clusterId: 'b', namespace: 'default' });
  });
});
