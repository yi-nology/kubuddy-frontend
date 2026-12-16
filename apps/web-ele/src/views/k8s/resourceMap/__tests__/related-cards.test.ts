import { describe, expect, it } from 'vitest';

import { buildRelatedCards } from '../relatedCards';

const nodes = new Map<any, any>([
  ['a', { id: 'a', kind: 'Pod', label: 'pod-a', namespace: 'ns' }],
  ['b', { id: 'b', kind: 'Service', label: 'svc-b', namespace: 'ns' }],
  ['c', { id: 'c', kind: 'ConfigMap', label: 'cm-c', namespace: 'ns' }],
]);

describe('详情抽屉「相关」卡片（对齐原版 DetailsDrawer 的 I 计算）', () => {
  it('单条边命中即标 both（原版首次默认 in/out 立即翻转为 both）', () => {
    const cards = buildRelatedCards(
      [
        {
          category: 'owner',
          id: 'e1',
          label: 'owner',
          source: 'a',
          target: 'b',
        },
        {
          category: 'reference',
          id: 'e3',
          label: 'reference',
          source: 'c',
          target: 'a',
        },
      ],
      'a',
      nodes,
    );
    expect(cards).toHaveLength(2);
    expect(cards.find((c) => c.nodeId === 'c')).toMatchObject({
      direction: 'both',
      relationText: 'reference',
    });
    expect(cards.find((c) => c.nodeId === 'b')).toMatchObject({
      direction: 'both',
      relationText: 'owner',
    });
  });

  it('同一对端多条边：方向按原版翻转、标签去重，排序 out→in→both', () => {
    const cards = buildRelatedCards(
      [
        {
          category: 'owner',
          id: 'e1',
          label: 'owner',
          source: 'a',
          target: 'b',
        },
        {
          category: 'selector',
          id: 'e2',
          label: 'selector',
          source: 'a',
          target: 'b',
        },
        {
          category: 'reference',
          id: 'e3',
          label: 'reference',
          source: 'c',
          target: 'a',
        },
      ],
      'a',
      nodes,
    );
    expect(cards.find((c) => c.nodeId === 'b')).toMatchObject({
      direction: 'in',
      relationText: 'owner, selector',
    });
    expect(cards[0]).toMatchObject({ nodeId: 'b' });
    expect(cards[1]).toMatchObject({ direction: 'both', nodeId: 'c' });
  });

  it('未选中或无相关边时返回空数组', () => {
    expect(buildRelatedCards([], '', nodes)).toEqual([]);
    expect(buildRelatedCards([], 'a', nodes)).toEqual([]);
  });
});
