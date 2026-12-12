import type { GraphNode } from '../graph';

import { describe, expect, it } from 'vitest';

import { countTreeNodes } from '../graph';

/**
 * `graphSize` 的树口径（对齐原版 `Ca()`）。
 *
 * 原版 GraphCanvas：`l.value = Ca(ue)`，`Ca` 递归数「分组树里的全部节点」，
 * Toolbar 再据 `graphSize < 50 && graphSize > 0` 决定是否渲染「全部展开」。
 * 关键点：**折叠组里的对象也要算**，否则大图会被误判成小图、多出一个按钮。
 */
function group(id: string, children: GraphNode[]): GraphNode {
  return {
    clusterId: 'c1',
    id,
    kind: 'Group',
    kubeObject: {},
    label: id,
    namespace: 'ns',
    nodes: children,
    sourceId: '',
    subtitle: '',
    weight: 500,
  } as GraphNode;
}

function leaf(id: string): GraphNode {
  return {
    clusterId: 'c1',
    id,
    kind: 'Pod',
    kubeObject: {},
    label: id,
    namespace: 'ns',
    sourceId: 'pods',
    subtitle: 'Pod / ns',
    weight: 500,
  } as GraphNode;
}

describe('countTreeNodes（graphSize 的递归口径）', () => {
  it('叶子节点算 1', () => {
    expect(countTreeNodes(leaf('p1'))).toBe(1);
  });

  it('组 + 子组 + 成员逐层累加', () => {
    const tree = group('ns-group', [
      group('cc-1', [leaf('p1'), leaf('p2'), leaf('p3')]),
      leaf('cm-1'),
    ]);
    // 1 个命名空间组 + 1 个连通分量组 + 4 个对象
    expect(countTreeNodes(tree)).toBe(6);
  });

  it('折叠不影响计数（折叠组的成员照样算进去）', () => {
    const collapsed = group('cc-1', [leaf('p1'), leaf('p2')]);
    collapsed.collapsed = true;
    expect(countTreeNodes(collapsed)).toBe(3);
  });
});
