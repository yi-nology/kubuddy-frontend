import { describe, expect, it } from 'vitest';

import { buildRelatedCards } from '../relatedCards';

const nodes = new Map<any, any>([
  ['a', { id: 'a', kind: 'Pod', label: 'pod-a', namespace: 'ns' }],
  ['b', { id: 'b', kind: 'Service', label: 'svc-b', namespace: 'ns' }],
  ['c', { id: 'c', kind: 'ConfigMap', label: 'cm-c', namespace: 'ns' }],
]);

describe('详情抽屉「相关」卡片', () => {
  it('按对方节点聚合多条边并去重标签', () => {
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
    expect(cards).toHaveLength(2);
    expect(cards.find((c) => c.nodeId === 'c')).toMatchObject({
      direction: 'out',
      relationText: 'reference',
    });
    expect(cards.find((c) => c.nodeId === 'b')).toMatchObject({
      direction: 'in',
      relationText: 'owner, selector',
    });
  });

  it('双向关系标 both，排序 out → in → both', () => {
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
          source: 'b',
          target: 'a',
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
    expect(cards.map((c) => c.direction)).toEqual(['out', 'both']);
    expect(cards[1]?.relationText).toBe('owner, selector');
  });

  it('未选中或无相关边时返回空数组', () => {
    expect(buildRelatedCards([], '', nodes)).toEqual([]);
    expect(buildRelatedCards([], 'a', nodes)).toEqual([]);
  });
});
