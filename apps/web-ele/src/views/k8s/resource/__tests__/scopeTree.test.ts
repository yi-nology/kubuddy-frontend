// @vitest-environment happy-dom
//
// 范围树非勾选模式（直连族）单选：#70
//
// 直连族列表页以 `:checkable="!directList"` 传入（无复选框、check-on-click-node 关闭），
// 此前 ScopeTree 只监听 @check/@node-expand ⇒ 点击节点毫无反应，默认多范围模式下
// 空范围不取数、列表永远停空态。这里回归「点节点 ⇒ emit update:modelValue」。
import { createApp, defineComponent, h } from 'vue';

import { describe, expect, it, vi } from 'vitest';

import ScopeTree from '../components/ScopeTree.vue';

const k8sNamespacesMock = vi.fn();

vi.mock('#/api/core/k8s', () => ({
  k8sNamespaces: (...args: any[]) => k8sNamespacesMock(...args),
}));

/** el-tree 桩：把节点渲染成可点按钮，点击时按 el-tree 的 node-click 约定回抛节点数据。 */
const TreeStub = defineComponent({
  name: 'ElTree',
  props: {
    checkOnClickNode: Boolean,
    data: { default: () => [], type: Array },
    highlightCurrent: Boolean,
    showCheckbox: Boolean,
  },
  emits: ['check', 'node-click', 'node-expand'],
  setup(props, { emit, expose }) {
    expose({
      filter: () => undefined,
      getCheckedKeys: () => [],
      setCheckedKeys: () => undefined,
      setCurrentKey: () => undefined,
    });
    return () =>
      h(
        'div',
        { class: 'el-tree' },
        (props.data as any[]).flatMap((node: any) => [
          h(
            'button',
            {
              class: 'tree-node',
              'data-key': node.key,
              key: node.key,
              onClick: () => emit('node-click', node),
            },
            node.label,
          ),
          ...((node.children ?? []) as any[]).map((child: any) =>
            h(
              'button',
              {
                class: 'tree-node',
                'data-key': child.key,
                key: child.key,
                onClick: () => emit('node-click', child),
              },
              child.label,
            ),
          ),
        ]),
      );
  },
});

function mountTree(props: Record<string, any>) {
  const emitted: string[][] = [];
  const app = createApp(ScopeTree, {
    ...props,
    'onUpdate:modelValue': (next: string[]) => {
      emitted.push(next);
    },
  });
  app.component('ElTree', TreeStub);
  app.component('ElInput', defineComponent({ render: () => h('input') }));
  const root = document.createElement('div');
  document.body.append(root);
  app.mount(root);
  return {
    click(key: string) {
      root
        .querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
        ?.click();
    },
    emitted,
    root,
    unmount: () => app.unmount(),
  };
}

describe('scopeTree · 非勾选模式节点点击（#70）', () => {
  it('点击集群节点 ⇒ 上抛 cid/* 范围', () => {
    const tree = mountTree({
      checkable: false,
      clusters: [
        { id: 'c1', name: '集群一' },
        { id: 'c2', name: '集群二' },
      ],
      modelValue: [],
      namespaced: false,
    });
    tree.click('c1');
    expect(tree.emitted).toEqual([['c1/*']]);
    tree.unmount();
  });

  it('点击名称空间节点 ⇒ 上抛 cid/ns 范围', async () => {
    k8sNamespacesMock.mockResolvedValue({
      items: [
        { metadata: { name: 'default' } },
        { metadata: { name: 'kube-system' } },
      ],
    });
    const tree = mountTree({
      checkable: false,
      clusters: [
        { id: 'c1', name: '集群一' },
        { id: 'c2', name: '集群二' },
      ],
      modelValue: [],
      namespaced: true,
    });
    // 等预载名称空间 + rebuild
    await new Promise((resolve) => setTimeout(resolve, 0));
    tree.click('c1/default');
    expect(tree.emitted).toEqual([['c1/default']]);
    tree.unmount();
  });

  it('已选同一范围 ⇒ 不重复上抛', () => {
    const tree = mountTree({
      checkable: false,
      clusters: [
        { id: 'c1', name: '集群一' },
        { id: 'c2', name: '集群二' },
      ],
      modelValue: ['c1/*'],
      namespaced: false,
    });
    tree.click('c1');
    expect(tree.emitted).toEqual([]);
    tree.unmount();
  });

  it('勾选模式（缓存族）点击节点不产生单选上抛', () => {
    const tree = mountTree({
      checkable: true,
      clusters: [
        { id: 'c1', name: '集群一' },
        { id: 'c2', name: '集群二' },
      ],
      modelValue: [],
      namespaced: false,
    });
    tree.click('c1');
    expect(tree.emitted).toEqual([]);
    tree.unmount();
  });
});
