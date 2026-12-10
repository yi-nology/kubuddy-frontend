import { describe, expect, it } from 'vitest';

import {
  countConditions,
  emptyFilterConditions,
  matchesFilterConditions,
  matchLabelCondition,
  matchNodeStatus,
  matchTaintCondition,
} from '../nodeFilters';

/**
 * 节点页「添加筛选」的匹配语义（规格来自原版 FilterBar-CBAJqDzA.js 的三个编辑器）。
 */
describe('节点页筛选条件匹配', () => {
  const node = {
    metadata: {
      labels: {
        'kubernetes.io/hostname': 'rpi5-022',
        'node-role.kubernetes.io/control-plane': '',
        tier: 'control',
      },
    },
    spec: {
      unschedulable: false,
      taints: [{ effect: 'NoSchedule', key: 'node-role', value: 'worker' }],
    },
    status: {
      conditions: [{ status: 'True', type: 'Ready' }],
    },
  };

  it('空条件的计数是 0', () => {
    expect(countConditions(emptyFilterConditions())).toBe(0);
  });

  it('标签：等于 / 不等于 / 存在 / 不存在 / 属于 / 不属于', () => {
    const labels = node.metadata.labels;
    expect(
      matchLabelCondition(labels, {
        id: '1',
        key: 'tier',
        operator: 'equals',
        values: ['control'],
      }),
    ).toBe(true);
    expect(
      matchLabelCondition(labels, {
        id: '1',
        key: 'tier',
        operator: 'notEquals',
        values: ['control'],
      }),
    ).toBe(false);
    expect(
      matchLabelCondition(labels, {
        id: '1',
        key: 'tier',
        operator: 'exists',
        values: [],
      }),
    ).toBe(true);
    expect(
      matchLabelCondition(labels, {
        id: '1',
        key: 'missing',
        operator: 'notExists',
        values: [],
      }),
    ).toBe(true);
    expect(
      matchLabelCondition(labels, {
        id: '1',
        key: 'tier',
        operator: 'in',
        values: ['worker', 'control'],
      }),
    ).toBe(true);
    expect(
      matchLabelCondition(labels, {
        id: '1',
        key: 'tier',
        operator: 'notIn',
        values: ['worker'],
      }),
    ).toBe(true);
  });

  it('污点：键 / 值 / 效果三个维度都可单独约束', () => {
    const taints = node.spec.taints;
    expect(
      matchTaintCondition(taints, {
        effect: '',
        id: '1',
        key: 'node-role',
        value: '',
      }),
    ).toBe(true);
    expect(
      matchTaintCondition(taints, {
        effect: '',
        id: '1',
        key: 'node-role',
        value: 'worker',
      }),
    ).toBe(true);
    expect(
      matchTaintCondition(taints, {
        effect: 'NoExecute',
        id: '1',
        key: 'node-role',
        value: 'worker',
      }),
    ).toBe(false);
    expect(
      matchTaintCondition(taints, {
        effect: '',
        id: '1',
        key: 'other',
        value: '',
      }),
    ).toBe(false);
  });

  it('状态：就绪 / 未就绪 / 已封禁 / 可调度', () => {
    expect(matchNodeStatus(node, 'ready')).toBe(true);
    expect(matchNodeStatus(node, 'notReady')).toBe(false);
    expect(matchNodeStatus(node, 'cordoned')).toBe(false);
    expect(matchNodeStatus(node, 'schedulable')).toBe(true);
    const cordoned = {
      ...node,
      spec: { ...node.spec, unschedulable: true },
    };
    expect(matchNodeStatus(cordoned, 'cordoned')).toBe(true);
    expect(matchNodeStatus(cordoned, 'schedulable')).toBe(false);
  });

  it('多条件是 AND 关系', () => {
    const conditions = {
      labels: [
        {
          id: '1',
          key: 'tier',
          operator: 'equals' as const,
          values: ['control'],
        },
      ],
      status: ['ready' as const],
      taints: [{ effect: '', id: '2', key: 'node-role', value: 'worker' }],
    };
    expect(matchesFilterConditions(node, conditions)).toBe(true);
    expect(
      matchesFilterConditions(node, {
        ...conditions,
        status: ['cordoned'],
      }),
    ).toBe(false);
  });
});
