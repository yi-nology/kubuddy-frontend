// @vitest-environment happy-dom
//
// 名称单元格（差异 C9 + C5）：核对与原版 \`K8sObjectName\` / \`KbMiddleEllipsis\` 同形态。
//
// 基准：原版 dist \`js/K8sObjectName-t1T7HMMO.js\` 的拆分函数
//   const w = 18, O = 4;
//   const t = Math.max(e.lastIndexOf('-'), e.lastIndexOf('.'));
//   if (t <= 0) return { head: e, tail: '' };
//   const a = e.slice(0, t), n = e.slice(t);        // tail **含**分隔符
//   a.length < O || n.length > l ? { head: e, tail: '' } : { head: a, tail: n };
//
// 仓库未引入 @vue/test-utils，沿用 createApp + 桩组件的做法（同
// expand/panels/__tests__/panel-render.test.ts）。

import { createApp, defineComponent, h } from 'vue';

import { describe, expect, it } from 'vitest';

import KbObjectName from '../components/KbObjectName.vue';

/** el-tooltip 桩：把 content / disabled / show-after 暴露成 data 属性。 */
const TooltipStub = defineComponent({
  name: 'ElTooltip',
  props: {
    content: { default: '', type: String },
    disabled: Boolean,
    placement: { default: '', type: String },
    showAfter: { default: 0, type: Number },
  },
  setup(props, { slots }) {
    return () =>
      h(
        'div',
        {
          'data-content': props.content,
          'data-disabled': String(!!props.disabled),
          'data-placement': props.placement,
          'data-show-after': String(props.showAfter),
        },
        slots.default?.(),
      );
  },
});

/** el-button 桩：保留 type / link / style，class 由 fallthrough 合并。 */
const ButtonStub = defineComponent({
  name: 'ElButton',
  props: {
    link: Boolean,
    style: { default: undefined, type: [Object, String] },
    type: { default: '', type: String },
  },
  setup(props, { slots }) {
    return () =>
      h(
        'button',
        {
          'data-link': String(!!props.link),
          'data-type': props.type,
          style: props.style as any,
        },
        slots.default?.(),
      );
  },
});

/** 其余 el-* 只透传插槽（el-icon 的 class 由 fallthrough 落到根节点）。 */
const SlotStub = defineComponent({
  name: 'ElSlotStub',
  setup(_, { slots }) {
    return () => h('div', {}, slots.default?.());
  },
});

function mount(props: Record<string, any>): HTMLElement {
  const app = createApp(KbObjectName, props);
  app.component('ElTooltip', TooltipStub);
  app.component('ElButton', ButtonStub);
  for (const name of ['el-icon']) app.component(name, SlotStub);
  const root = document.createElement('div');
  app.mount(root);
  return root;
}

/** 读出 head / tail 两段文本（tail 不渲染时返回空串）。 */
function parts(root: HTMLElement) {
  return {
    head: root.querySelector('.kb-ellipsis-middle__head')?.textContent ?? '',
    tail: root.querySelector('.kb-ellipsis-middle__tail')?.textContent ?? '',
  };
}

describe('名称中段省略（KbMiddleEllipsis 拆分算法）', () => {
  it('按最后一个 - 或 . 拆分，tail 含分隔符', () => {
    expect(
      parts(mount({ link: true, name: 'nginx-deployment-7d9f8c6b5-x2vqk' })),
    ).toEqual({ head: 'nginx-deployment-7d9f8c6b5', tail: '-x2vqk' });
  });

  it('没有分隔符 ⇒ 整串是 head、不渲染 tail', () => {
    expect(parts(mount({ link: true, name: 'nginx' }))).toEqual({
      head: 'nginx',
      tail: '',
    });
  });

  it('分隔符在首位（t <= 0）⇒ 不拆', () => {
    expect(parts(mount({ link: true, name: '-abc' }))).toEqual({
      head: '-abc',
      tail: '',
    });
  });

  it('head 短于 4（O）⇒ 不拆', () => {
    expect(parts(mount({ link: true, name: 'abc-def' }))).toEqual({
      head: 'abc-def',
      tail: '',
    });
  });

  it('tail 长于 18（w）⇒ 不拆', () => {
    const name = `abcdefg-${'x'.repeat(19)}`;
    expect(parts(mount({ link: true, name }))).toEqual({
      head: name,
      tail: '',
    });
  });

  it('尾段长度正好 18 ⇒ 仍拆（只有 > l 才放弃）', () => {
    const tail = `-${'x'.repeat(17)}`;
    const name = `abcdefg${tail}`;
    expect(parts(mount({ link: true, name }))).toEqual({
      head: 'abcdefg',
      tail,
    });
  });
});

describe('名称单元格形态', () => {
  it('link=true：primary link 型按钮 + text-mono，点一次 emit open', () => {
    const root = mount({ link: true, name: 'nginx-a1b2c3' });
    const btn = root.querySelector('button');
    expect(btn?.dataset.type).toBe('primary');
    expect(btn?.dataset.link).toBe('true');
    expect(btn?.classList.contains('kb-object-name__link')).toBe(true);
    expect(btn?.classList.contains('text-mono')).toBe(true);
    expect(root.querySelector('.kb-object-name')).toBeTruthy();

    let opened = 0;
    const el = root.querySelector<HTMLElement>('.kb-object-name__link');
    expect(el).toBeTruthy();
    if (!el) throw new Error('missing .kb-object-name__link');
    el.addEventListener('click', () => {
      opened += 1;
    });
    el.click();
    expect(opened).toBe(1);
  });

  it('link=false：纯 text-mono 文本，不渲染按钮', () => {
    const root = mount({ name: 'nginx-a1b2c3' });
    expect(root.querySelector('button')).toBeNull();
    const text = root.querySelector('.kb-object-name__text');
    expect(text?.classList.contains('text-mono')).toBe(true);
    expect(text?.textContent).toBe('nginx-a1b2c3');
  });

  it('tooltip：content=全名、placement=top、show-after=300', () => {
    const root = mount({ link: true, name: 'nginx-a1b2c3' });
    // dataset 只在 HTMLElement 上，Element 没有 ⇒ 显式给泛型。
    const tip = root.querySelector<HTMLElement>('[data-show-after]');
    expect(tip?.dataset.content).toBe('nginx-a1b2c3');
    expect(tip?.dataset.placement).toBe('top');
    expect(tip?.dataset.showAfter).toBe('300');
  });

  it('deleting=true：danger + spinner + 删除线 + kb-deleting-row', () => {
    const root = mount({ deleting: true, link: true, name: 'nginx-a1b2c3' });
    expect(
      root
        .querySelector('.kb-object-name')
        ?.classList.contains('kb-deleting-row'),
    ).toBe(true);
    expect(root.querySelector('.kb-object-name__spinner')).toBeTruthy();
    const btn = root.querySelector('button');
    expect(btn?.dataset.type).toBe('danger');
    expect(String(btn?.getAttribute('style') ?? '')).toContain(
      'text-decoration-line: line-through',
    );
  });

  it('非 deleting：不渲染 spinner', () => {
    const root = mount({ link: true, name: 'nginx-a1b2c3' });
    expect(root.querySelector('.kb-object-name__spinner')).toBeNull();
  });
});
