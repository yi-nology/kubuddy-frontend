import { describe, expect, it } from 'vitest';

import { createdAtBounds, filterClusterRows } from '../filters';

/**
 * 集群列表筛选（原版 6 项：编号 / 集群名称 / 导入方式 / 导入状态 / 集群状态 / 创建时间）。
 */
const rows = [
  {
    createdAt: 1000,
    healthStatus: '',
    importStatus: 'success',
    importType: 'kubeconfig',
    name: 'k3s43',
    status: 'ready',
    uid: 'a1nexfdjki68',
  },
  {
    createdAt: 2000,
    healthStatus: '',
    importStatus: 'failed',
    importType: 'token',
    name: 'k8s-226-120',
    status: 'error',
    uid: 'a34hv91r1l34',
  },
  {
    createdAt: 3000,
    healthStatus: '',
    importStatus: 'success',
    importType: 'kubeconfig',
    name: 'prod-home',
    status: 'unknown',
    uid: 'a2os0vi1dzwg',
  },
];

describe('filterClusterRows', () => {
  it('无条件 ⇒ 原样返回（新数组）', () => {
    expect(filterClusterRows(rows, {})).toHaveLength(3);
    expect(filterClusterRows(rows, {})).not.toBe(rows);
  });

  it('编号 / 名称是包含匹配，且忽略空白', () => {
    expect(filterClusterRows(rows, { name: 'k3s' }).map((r) => r.name)).toEqual(
      ['k3s43'],
    );
    expect(
      filterClusterRows(rows, { uid: ' hv91r ' }).map((r) => r.name),
    ).toEqual(['k8s-226-120']);
    expect(filterClusterRows(rows, { name: '   ' })).toHaveLength(3);
  });

  it('导入方式 / 导入状态 / 集群状态是精确匹配', () => {
    expect(filterClusterRows(rows, { importType: 'token' })).toHaveLength(1);
    expect(filterClusterRows(rows, { importStatus: 'success' })).toHaveLength(
      2,
    );
    expect(filterClusterRows(rows, { healthStatus: 'unknown' })).toHaveLength(
      1,
    );
    // 前缀不算命中（精确口径）
    expect(filterClusterRows(rows, { importStatus: 'suc' })).toHaveLength(0);
  });

  it('多条件与关系', () => {
    expect(
      filterClusterRows(rows, {
        healthStatus: 'ready',
        importStatus: 'success',
      }),
    ).toHaveLength(1);
  });

  it('创建时间区间含端点', () => {
    expect(
      filterClusterRows(rows, { createdFrom: 2000, createdTo: 3000 }),
    ).toHaveLength(2);
    expect(filterClusterRows(rows, { createdFrom: 2001 })).toHaveLength(1);
  });
});

describe('createdAtBounds', () => {
  it('空区间 ⇒ 不限', () => {
    expect(createdAtBounds(null)).toEqual({});
    expect(createdAtBounds(undefined)).toEqual({});
  });

  it('正常区间 ⇒ 上下界', () => {
    expect(createdAtBounds([10, 20])).toEqual({
      createdFrom: 10,
      createdTo: 20,
    });
  });
});
