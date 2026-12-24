// @vitest-environment happy-dom
//
// #82：「暂停滚动」期间新日志进缓冲但视图冻结，点「继续滚动」必须一次性补回。
import { createApp, defineComponent, h } from 'vue';

import { describe, expect, it, vi } from 'vitest';

import K8sTerminalLogs from '../K8sTerminalLogs.vue';

const mocks = vi.hoisted(() => ({
  onChunk: null as ((text: string) => void) | null,
  openLogStream: vi.fn(async (..._args: any[]) => ({ ok: true })),
  readLogStream: vi.fn(
    async (
      _response: any,
      onChunk: (text: string) => void,
      ..._rest: any[]
    ) => {
      mocks.onChunk = onChunk;
    },
  ),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({
    meta: {},
    params: { clusterId: 'c1', name: 'pod1', namespace: 'default' },
    query: { container: 'app' },
  }),
}));
vi.mock('#/adapter/element-plus', () => ({
  ElMessage: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));
vi.mock('#/api/core/cluster', () => ({
  getCluster: vi.fn(async () => ({ metadata: { name: 'cluster-a' } })),
}));
vi.mock('#/api/request', () => ({
  requestClient: {
    get: vi.fn(async () => ({ spec: { containers: [{ name: 'app' }] } })),
  },
}));
vi.mock('#/api/core/logstream', async (importOriginal) => {
  const actual = await importOriginal<any>();
  const open = mocks.openLogStream as unknown as (...args: any[]) => any;
  const read = mocks.readLogStream as unknown as (...args: any[]) => any;
  return {
    ...actual,
    openLogStream: (...args: any[]) => open(...args),
    readLogStream: (...args: any[]) => read(...args),
  };
});

const ButtonStub = defineComponent({
  emits: ['click'],
  setup(_, { emit, slots }) {
    return () =>
      h('button', { onClick: () => emit('click') }, slots.default?.());
  },
});
const BoxStub = defineComponent({
  setup(_, { slots }) {
    return () => h('div', slots.default?.());
  },
});

function mount() {
  const app = createApp(K8sTerminalLogs);
  for (const name of [
    'el-alert',
    'el-dropdown',
    'el-dropdown-item',
    'el-dropdown-menu',
    'el-option',
    'el-select',
    'el-tag',
    'el-tooltip',
  ]) {
    app.component(name, BoxStub);
  }
  app.component('ElButton', ButtonStub);
  app.component('ElInput', BoxStub);
  const root = document.createElement('div');
  document.body.append(root);
  app.mount(root);
  return { app, root };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function linesOf(root: HTMLElement): string[] {
  return [...root.querySelectorAll('.kb-log-content span')].map(
    (el) => el.textContent ?? '',
  );
}

function emitChunk(text: string) {
  const onChunk = mocks.onChunk;
  if (!onChunk) throw new Error('readLogStream 尚未回调 onChunk');
  onChunk(text);
}

describe('k8sTerminalLogs · 暂停滚动不丢日志（#82）', () => {
  it('暂停期间的行在继续后补回视图', async () => {
    const { app, root } = mount();
    await flush();
    expect(mocks.onChunk).toBeTruthy();
    // 正常阶段：两行
    emitChunk('line-1\nline-2\n');
    await flush();
    expect(linesOf(root)).toEqual(['line-1', 'line-2']);

    // 点「暂停滚动」
    const pauseBtn = [...root.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('暂停滚动'),
    );
    expect(pauseBtn).toBeTruthy();
    pauseBtn?.click();
    await flush();

    // 暂停期间来了新行：视图冻结，不立即出现
    emitChunk('paused-1\npaused-2\n');
    await flush();
    expect(linesOf(root)).toEqual(['line-1', 'line-2']);

    // 点「继续滚动」⇒ 补回暂停期间的行
    const resumeBtn = [...root.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('继续滚动'),
    );
    expect(resumeBtn).toBeTruthy();
    resumeBtn?.click();
    await flush();
    expect(linesOf(root)).toEqual(['line-1', 'line-2', 'paused-1', 'paused-2']);
    app.unmount();
  });
});
