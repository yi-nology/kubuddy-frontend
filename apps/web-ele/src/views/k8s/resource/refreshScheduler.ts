/**
 * 资源列表页自动刷新调度器（#77）。
 *
 * 旧实现只用 `setTimeout` 句柄取消：一旦定时回调已经触发、正在 `await loadItems()`，
 * `clearTimeout` 就无效；回调返回后仍按局部 remaining 重新排下一轮 ⇒
 * 用户点「停止」/切档/离开页面后旧链继续轮询，甚至两条链并行。
 *
 * 这里用 generation token 解决：`cancel()` / 重新 `schedule()` / `dispose()`
 * 都会递增 generation 并清掉当前计时器；回调 await 返回后若 generation 变了
 * 或已 dispose，就不再重排。
 */
export interface RefreshScheduler {
  /** 取消当前链（递增 generation，使在飞回调失效）。 */
  cancel(): void;
  /** 组件卸载：取消并永久禁用。 */
  dispose(): void;
  /** 启动一条新链（先取消旧链）。 */
  schedule(seconds: number, count: number): void;
}

export function createRefreshScheduler(options: {
  /** 剩余次数变化（含归零）。 */
  onProgress?: (remaining: number) => void;
  /** 链跑完后回调（用于把 refreshOption 复位）。 */
  onStop?: () => void;
  /** 每轮执行的取数。 */
  run: () => Promise<unknown>;
}): RefreshScheduler {
  let timer: null | ReturnType<typeof setTimeout> = null;
  let generation = 0;
  let disposed = false;

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function cancel(): void {
    generation += 1;
    clearTimer();
  }

  function tick(seconds: number, remaining: number, gen: number): void {
    timer = setTimeout(async () => {
      timer = null;
      await options.run();
      // 回调期间被停止 / 切档 / 卸载 ⇒ 不得再排下一轮
      if (disposed || gen !== generation) return;
      const left = remaining - 1;
      options.onProgress?.(left);
      if (left > 0) {
        tick(seconds, left, gen);
      } else {
        cancel();
        options.onStop?.();
      }
    }, seconds * 1000);
  }

  function schedule(seconds: number, count: number): void {
    if (disposed) return;
    cancel();
    const gen = generation;
    tick(seconds, count, gen);
  }

  function dispose(): void {
    disposed = true;
    cancel();
  }

  return { cancel, dispose, schedule };
}
