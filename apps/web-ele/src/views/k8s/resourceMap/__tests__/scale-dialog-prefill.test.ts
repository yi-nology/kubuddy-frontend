// @vitest-environment happy-dom
//
// 这个用例要真挂载组件（读 el-input-number 的输入值）⇒ 需要 DOM 环境。
// 本仓其余用例都不碰 DOM，因此默认环境是 node，这里必须显式声明
// happy-dom（workspace 已把 happy-dom 列为依赖）。

import { createApp, defineComponent, h } from 'vue';

import { describe, expect, it, vi } from 'vitest';

import ScaleDialog from '../components/ScaleDialog.vue';

/**
 * 回归：伸缩对话框**首次打开**就要把输入框填成对象当前的 `spec.replicas`。
 *
 * 缺陷形态（2026-12-07 在 43 环境实测踩到）：父组件
 *   `<ScaleDialog v-if="scaleTarget" v-model="scaleVisible" :node="scaleTarget" />`
 * 而 `scaleVisible` 的 getter 就是 `scaleTarget !== null` —— 点「伸缩」时
 * `v-if` 与 `v-model` 在**同一个 tick** 变真，组件挂载时 `modelValue` 已经是
 * `true`。原实现 `watch(() => props.modelValue, …)` 没有 `immediate`，
 * 于是这个 watch 在首次打开时**从不触发**，`replicas` 停在 `ref(1)` 默认值：
 * 对一个 10 副本的 Deployment，弹窗显示「1」，用户只点「确认」就被缩到 1
 * （实测 hello-server 由 10 → 1，见 kubectl 事件 Scaled down … to 1 from 11）。
 *
 * 这里直接挂载真实组件并**在挂载时就让 modelValue=true**，复刻线上的挂载时机；
 * 去掉 `immediate` 本用例必红。
 *
 * 说明：仓库未引入 @vue/test-utils，沿用 `createApp` + 桩组件（同
 * `composables/__tests__/useMetricsPanel.test.ts` 的做法）。
 */

vi.mock('#/adapter/element-plus', () => ({
  ElMessage: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

vi.mock('#/api/core/k8s', () => ({
  k8sGetPath: vi.fn(),
  k8sPutPath: vi.fn(),
}));

/** el-input-number 桩：把 modelValue 渲染出来，供断言读取。 */
const InputNumberStub = defineComponent({
  name: 'ElInputNumber',
  props: { modelValue: { default: null, type: Number } },
  setup(props) {
    return () =>
      h('span', { 'data-testid': 'replicas' }, String(props.modelValue));
  },
});

/** el-dialog 桩：modelValue 为真时渲染默认插槽（组件用 v-model 控制显隐）。 */
const DialogStub = defineComponent({
  name: 'ElDialog',
  props: { modelValue: { default: false, type: Boolean } },
  setup(props, { slots }) {
    return () =>
      props.modelValue
        ? h('div', { 'data-testid': 'dialog' }, slots.default?.())
        : null;
  },
});

/** el-form / el-form-item 桩：只透传插槽。 */
const SlotStub = defineComponent({
  setup(_, { slots }) {
    return () => h('div', {}, slots.default?.());
  },
});

/** 以「挂载时 modelValue 已为 true」的方式挂载（= 线上真实时机）。 */
function mountOpen(node: any, modelValue = true) {
  const host = document.createElement('div');
  document.body.append(host);
  const app = createApp(ScaleDialog, { modelValue, node });
  app.component('ElDialog', DialogStub);
  app.component('ElForm', SlotStub);
  app.component('ElFormItem', SlotStub);
  app.component('ElInputNumber', InputNumberStub);
  app.component('ElButton', SlotStub);
  app.mount(host);
  return { app, host };
}

function replicasText(host: HTMLElement): string {
  return (
    host.querySelector('[data-testid="replicas"]')?.textContent ?? '(missing)'
  );
}

function nodeWith(replicas: number | undefined) {
  return {
    clusterId: 'a2n424b05zpc',
    id: 'uid-1',
    kubeObject: replicas === undefined ? {} : { spec: { replicas } },
    kind: 'Deployment',
    label: 'hello-server',
    namespace: 'traffic-test',
    sourceId: 'deployments',
  };
}

describe('scaleDialog 打开时预填当前副本数', () => {
  it('挂载即打开 ⇒ 填成对象的 spec.replicas（10 而不是默认 1）', () => {
    const { app, host } = mountOpen(nodeWith(10));
    expect(replicasText(host)).toBe('10');
    app.unmount();
    host.remove();
  });

  it('0 副本也要原样预填（不能被默认值吞掉）', () => {
    const { app, host } = mountOpen(nodeWith(0));
    expect(replicasText(host)).toBe('0');
    app.unmount();
    host.remove();
  });

  it('对象缺 spec.replicas 时按原版口径回落 1', () => {
    const { app, host } = mountOpen(nodeWith(undefined));
    expect(replicasText(host)).toBe('1');
    app.unmount();
    host.remove();
  });
});
