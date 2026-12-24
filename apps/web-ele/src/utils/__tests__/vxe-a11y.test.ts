import { afterEach, describe, expect, it } from 'vitest';

import { disposeSortObserver, watchSortStates } from '../vxe-a11y';

/**
 * #78：watchSortStates 的模块级 MutationObserver 需要 dispose 入口 ——
 * 列表页卸载后观察器与页面闭包不能继续存活。
 */
function mountHeader(): { root: HTMLElement; th: HTMLElement } {
  const root = document.createElement('div');
  root.innerHTML =
    '<table><thead><tr><th><span class="vxe-cell--title">名称</span>' +
    '<span class="vxe-cell--sort"></span></th></tr></thead></table>';
  document.body.append(root);
  const th = root.querySelector('th');
  if (!th) throw new Error('表头 th 未渲染');
  return { root, th };
}

afterEach(() => {
  disposeSortObserver();
  document.body.replaceChildren();
});

describe('vxe-a11y · 排序观察器生命周期（#78）', () => {
  it('watchSortStates 把 vxe 排序 span 换成 button.caret-wrapper', () => {
    const { root, th } = mountHeader();
    watchSortStates(() => [{ order: 'ascending', title: '名称' }], root);
    expect(th.querySelector('button.caret-wrapper')).toBeTruthy();
    expect(th.querySelector('span.vxe-cell--sort')).toBeNull();
    expect(th.getAttribute('aria-sort')).toBe('ascending');
  });

  it('disposeSortObserver 后 DOM 变化不再被补丁（观察器已断开）', async () => {
    const { root, th } = mountHeader();
    watchSortStates(() => [], root);
    expect(th.querySelector('button.caret-wrapper')).toBeTruthy();
    disposeSortObserver();
    // 模拟 vxe 重绘表头：插入一个新的 span.vxe-cell--sort
    const span = document.createElement('span');
    span.className = 'vxe-cell--sort';
    th.append(span);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(th.querySelector('span.vxe-cell--sort')).toBeTruthy();
    expect(th.querySelector('button.caret-wrapper')?.textContent ?? '').toBe(
      '',
    );
  });
});
