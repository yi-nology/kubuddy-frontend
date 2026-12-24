import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRefreshScheduler } from '../refreshScheduler';

/* eslint-disable unicorn/prefer-promise-with-resolvers -- 延迟 Promise 桩；engines 声明 Node >= 20.12，不支持 Promise.withResolvers */

/**
 * #77：自动刷新定时器在请求进行中必须能停止。
 *
 * 场景：定时触发 → loadItems 在飞（未返回）→ 用户点停止 / 组件卸载 →
 * 请求返回后不得再排下一轮（旧实现会继续轮询）。
 */
describe('refreshScheduler · 请求进行中停止（#77）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('正常推进：按 count 次执行后自动停止并回调 onStop', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const onStop = vi.fn();
    const progress = vi.fn();
    const scheduler = createRefreshScheduler({
      onProgress: progress,
      onStop,
      run,
    });
    scheduler.schedule(2, 2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenLastCalledWith(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(onStop).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('请求在飞时点停止：请求返回后不再重排', async () => {
    let resolveRun: () => void = () => undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );
    const scheduler = createRefreshScheduler({ run });
    scheduler.schedule(2, 5);
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(1);
    // 请求还没返回，用户点停止
    scheduler.cancel();
    resolveRun();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('请求在飞时切档（重新 schedule）：旧链失效、只保留新链', async () => {
    let resolveRun: () => void = () => undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );
    const scheduler = createRefreshScheduler({ run });
    scheduler.schedule(2, 5);
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(1);
    // 在旧请求未返回时切到新档
    scheduler.schedule(3, 1);
    resolveRun();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(2000);
    // 旧链不应在 2 秒后重排
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    // 新链按 3 秒触发
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('dispose 后请求返回不再重排', async () => {
    let resolveRun: () => void = () => undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );
    const scheduler = createRefreshScheduler({ run });
    scheduler.schedule(2, 5);
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.dispose();
    resolveRun();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
