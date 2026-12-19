/**
 * 「页面已经自己弹过错误提示」的认领表（零依赖，可被 adapter 与 request 层共用）。
 *
 * 背景：原版 v4.3.7.3 的响应拦截器在失败时**同步**弹一条全局错误提示
 * （`uv(e)` → `ra(e, 标题)`），然后调用方若也 `ElMessage.error(...)`，用户会看到两条。
 * 原版靠每个调用点手动传 `{ignoreError: true}`（69 处）来避免这件事。
 *
 * 复刻端有 **157 处 / 74 个文件** 的页面级 `ElMessage.error(...)`，绝大多数都在
 * `catch (e) { ElMessage.error(e?.message ?? '...') }` 里。逐点加开关既容易漏、又
 * 在下次新增页面时立刻复发。所以复刻改成「**默认全局提示 + 局部认领即让位**」：
 *
 *   1. 请求失败 ⇒ 请求层安排一条**延后一个宏任务**的全局提示（`scheduleHttpErrorToast`）；
 *   2. 若这段时间内页面自己弹过错误提示（`ElMessage.error(...)`，由
 *      `adapter/element-plus.ts` 的包装统一记账）⇒ 记为「已认领」；
 *   3. 宏任务到点：已认领 ⇒ 全局这条**不弹**；没人认领 ⇒ 弹（与原版一致）。
 *
 * 为什么是「宏任务」而不是同步：Promise 的 catch 是微任务，在同一轮里必然先于定时器跑完，
 * 所以页面那一条一定先记账。
 *
 * ⚠️ 仍是「时间相邻」的近似：页面为**别的原因**弹的错误提示，也会把同刻的全局提示压掉。
 * 这与原版 `grouping`（同文案合并）的实际观感一致，且不会丢信息（用户眼前已有一条错误）。
 */
let lastClaimAt = 0;

/** 正在弹「全局提示」时置 true：那一条不是页面认领。 */
let suppressDepth = 0;

/** 全局提示自己弹一条（调用期间不让 adapter 把它记成「页面认领」）。 */
export function runAsGlobalToast<T>(run: () => T): T {
  suppressDepth += 1;
  try {
    return run();
  } finally {
    suppressDepth -= 1;
  }
}

/** 当前是否正在弹全局提示。 */
export function isInGlobalToast(): boolean {
  return suppressDepth > 0;
}

/** 页面弹了一条错误提示（由 adapter 的 ElMessage 包装调用）。 */
export function claimLocalErrorToast(): void {
  if (suppressDepth > 0) return;
  lastClaimAt = Date.now();
}

/**
 * 这次失败是否已被页面认领：认领时间**不早于**失败时间即算认领。
 *
 * @param failedAt 请求失败（安排全局提示）时的 `Date.now()`
 */
export function isLocalErrorToastClaimed(failedAt: number): boolean {
  return lastClaimAt >= failedAt;
}

/** 仅供单测：清空认领记录。 */
export function resetLocalErrorToastClaim(): void {
  lastClaimAt = 0;
  suppressDepth = 0;
}
