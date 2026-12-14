import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { installGlobalErrorHandlers } from '../global-errors';

const surface = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock('#/adapter/element-plus', () => ({
  ElMessage: {
    error: (message: string) => surface.error(message),
  },
}));

function fakeApp() {
  return { config: {} } as any;
}

/**
 * 全局兜底的回归：安装幂等 + 「未处理错误会被记录并提示」。
 *
 * 注意 installGlobalErrorHandlers 是**进程级**安装（window 监听只能装一次），
 * 所以这里用一个共享 app 装一次，各用例复用它的 handler。
 */
describe('global-errors', () => {
  const app = fakeApp();

  beforeAll(() => {
    installGlobalErrorHandlers(app);
  });

  beforeEach(() => {
    surface.error.mockClear();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('挂上 errorHandler，且重复安装不覆盖（幂等）', () => {
    const handler = app.config.errorHandler;
    expect(typeof handler).toBe('function');

    const another = fakeApp();
    installGlobalErrorHandlers(another);
    // 第二次调用是空操作：既不覆盖已装的，也不给新 app 装
    expect(app.config.errorHandler).toBe(handler);
    expect(another.config.errorHandler).toBeUndefined();
  });

  it('组件错误提示一次（同一错误对象不重复提示）', () => {
    const error = new Error('渲染失败-alpha');
    app.config.errorHandler(error, null, 'render');
    app.config.errorHandler(error, null, 'render');
    expect(surface.error).toHaveBeenCalledTimes(1);
  });

  it('未处理的 Promise 拒绝会被提示', () => {
    const event: any = new Event('unhandledrejection');
    event.reason = new Error('异步失败-beta');
    window.dispatchEvent(event);
    expect(surface.error).toHaveBeenCalledTimes(1);
  });

  it('浏览器良性通知（ResizeObserver 循环）不算应用错误、不提示用户', () => {
    // 2026-12-14 页面回归实测：/config/health 等布局密集页会触发 Chrome 的
    // "ResizeObserver loop completed with undelivered notifications."，
    // 原版没有这层兜底、不会产生这类噪声 ⇒ 复刻侧也不该把它当错误上报。
    const event: any = new Event('error');
    event.message =
      'ResizeObserver loop completed with undelivered notifications.';
    event.filename = 'http://10.60.226.43:30893/config/health';
    window.dispatchEvent(event);
    expect(surface.error).not.toHaveBeenCalled();
  });

  it('真正的脚本错误仍会被提示', () => {
    const event: any = new Event('error');
    event.message = '真正炸了-gamma';
    event.error = new Error('真正炸了-gamma');
    window.dispatchEvent(event);
    expect(surface.error).toHaveBeenCalledTimes(1);
  });

  it('登出后同一文案的重复提示被节流（5s 内只弹一次）', () => {
    const event1: any = new Event('unhandledrejection');
    event1.reason = new Error('网络连接失败，请检查网络后重试');
    window.dispatchEvent(event1);
    const event2: any = new Event('unhandledrejection');
    event2.reason = new Error('网络连接失败，请检查网络后重试');
    window.dispatchEvent(event2);
    expect(surface.error).toHaveBeenCalledTimes(1);
  });
});
