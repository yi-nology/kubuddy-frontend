import type { RuleRow, Scope } from '../auditRules';

import { describe, expect, it } from 'vitest';

import { fromRows, rulesKey, toRows, validateRules } from '../auditRules';

const emptyRows = (): Record<Scope, RuleRow[]> => ({
  cluster: [],
  kuboard: [],
  namespace: [],
});

describe('auditRules（#98）', () => {
  it('通配 block 规则保存后不写 resources: []（省略字段）', () => {
    const rows = toRows([
      { action: 'block', apiGroup: '*', verbs: ['get', 'list'] },
    ]);
    expect(rows[0]).toMatchObject({
      action: 'block',
      apiGroup: '*',
      resources: [],
      verbs: ['get', 'list'],
    });
    const out = fromRows('kuboard', rows);
    expect(out[0]).toEqual({
      action: 'block',
      apiGroup: '*',
      verbs: ['get', 'list'],
    });
    expect('resources' in (out[0] as object)).toBe(false);
  });

  it('namespace 规则保留 cluster 与 namespaces，多值不丢', () => {
    const rows = toRows([
      {
        action: 'pass',
        apiGroup: 'api',
        cluster: 'c1',
        namespaces: ['ns1', 'ns2'],
        resources: ['pods/exec'],
        verbs: ['create'],
      },
    ]);
    expect(rows[0]?.cluster).toBe('c1');
    expect(rows[0]?.namespaces).toEqual(['ns1', 'ns2']);
    const out = fromRows('namespace', rows);
    expect(out[0]).toEqual({
      action: 'pass',
      apiGroup: 'api',
      cluster: 'c1',
      namespaces: ['ns1', 'ns2'],
      resources: ['pods/exec'],
      verbs: ['create'],
    });
  });

  it('namespace 规则 cluster=* 时省略 namespaces', () => {
    const out = fromRows('namespace', [
      {
        action: 'block',
        apiGroup: '*',
        cluster: '*',
        clusters: [],
        namespaces: ['ns1'],
        resources: [],
        verbs: ['get', 'list'],
      },
    ]);
    expect(out[0]).toEqual({
      action: 'block',
      apiGroup: '*',
      cluster: '*',
      verbs: ['get', 'list'],
    });
  });

  it('cluster 规则保留多值 clusters', () => {
    const rows = toRows([
      {
        action: 'pass',
        apiGroup: '*',
        clusters: ['c1', 'c2'],
        verbs: ['list'],
      },
    ]);
    expect(rows[0]?.clusters).toEqual(['c1', 'c2']);
    expect(fromRows('cluster', rows)[0]?.clusters).toEqual(['c1', 'c2']);
  });

  it('默认配置 round-trip 后通过校验', () => {
    const kuboard = toRows([
      { action: 'block', apiGroup: '*', verbs: ['get', 'list'] },
    ]);
    const namespace = toRows([
      {
        action: 'pass',
        apiGroup: 'api',
        cluster: '*',
        resources: ['pods/exec'],
        verbs: ['create'],
      },
      { action: 'block', apiGroup: '*', cluster: '*', verbs: ['get', 'list'] },
    ]);
    const rows: Record<Scope, RuleRow[]> = {
      cluster: [],
      kuboard,
      namespace,
    };
    expect(validateRules(rows)).toBeNull();
  });

  it('校验：namespace 缺 cluster / apiGroup 非 * 缺 resources / verbs 为空', () => {
    const rows = emptyRows();
    rows.namespace.push({
      action: 'pass',
      apiGroup: '*',
      cluster: '',
      clusters: [],
      namespaces: [],
      resources: [],
      verbs: ['get'],
    });
    expect(validateRules(rows)).toContain('cluster 不能为空');

    const rows2 = emptyRows();
    rows2.kuboard.push({
      action: 'pass',
      apiGroup: 'apps',
      cluster: '',
      clusters: [],
      namespaces: [],
      resources: [],
      verbs: ['get'],
    });
    expect(validateRules(rows2)).toContain('resources 不能为空');

    const rows3 = emptyRows();
    rows3.cluster.push({
      action: 'pass',
      apiGroup: '*',
      cluster: '',
      clusters: [],
      namespaces: [],
      resources: [],
      verbs: [],
    });
    expect(validateRules(rows3)).toContain('verbs 不能为空');
  });

  it('规则数组键名', () => {
    expect(rulesKey('kuboard')).toBe('kuboardRules');
    expect(rulesKey('cluster')).toBe('clusterRules');
    expect(rulesKey('namespace')).toBe('namespaceRules');
  });
});
