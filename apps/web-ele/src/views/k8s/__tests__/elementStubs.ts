import type { App, FunctionalComponent } from 'vue';

import { defineComponent, h } from 'vue';

/** 真实组件挂载测试共用的 Element Plus 插槽和展示组件。 */
export const SlotStub: FunctionalComponent = (_, { slots }) =>
  h('div', {}, slots.default?.());

/** el-button 桩：保留 type / link / style，class 由 fallthrough 合并。 */
export const ButtonStub = defineComponent({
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

/** 表格只展示列头，不执行缺少行数据的作用域插槽。 */
export function registerPanelStubs(app: App) {
  const card: FunctionalComponent = (_, { slots }) =>
    h('div', { class: 'stub-card' }, [slots.header?.(), slots.default?.()]);
  const table: FunctionalComponent = (_, { slots }) =>
    h('div', { class: 'stub-table' }, slots.default?.());
  const column: FunctionalComponent<{ label?: string }> = ({ label }) =>
    h('div', { class: 'stub-column' }, label ?? '');
  const empty: FunctionalComponent<{ description?: string }> = ({
    description,
  }) => h('div', { class: 'stub-empty' }, description ?? '');
  const progress: FunctionalComponent<{ percentage?: number }> = ({
    percentage,
  }) =>
    h('div', {
      class: 'stub-progress',
      'data-percentage': String(percentage ?? 0),
    });
  const alert: FunctionalComponent<{ title?: string }> = ({ title }) =>
    h('div', { class: 'stub-alert' }, title ?? '');
  app.component('ElCard', card);
  app.component('ElTable', table);
  app.component('ElTableColumn', column);
  app.component('ElEmpty', empty);
  app.component('ElProgress', progress);
  app.component('ElAlert', alert);
  for (const name of [
    'ElIcon',
    'ElTag',
    'ElTooltip',
    'ElButton',
    'ElLink',
    'ElDivider',
    'ElBadge',
    'ElSwitch',
    'ElInputNumber',
  ]) {
    app.component(name, SlotStub);
  }
}
