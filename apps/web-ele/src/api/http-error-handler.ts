/**
 * 全局 HTTP 错误提示的「注册回调」桥（与 forbidden-handler / setUnauthorizedHandler 同一套路）。
 *
 * 为什么不让 `api/request.ts` 直接 import `utils/http-error-toast.ts`：
 * 后者要用 `ElMessage`，而 `ElMessage` 只能从 `#/adapter/element-plus` 引，那个模块会
 * 顺带 import 一堆 element-plus 的 style/css ⇒ 所有 import 了 request.ts 的单测在 Node
 * 里直接炸 `Unknown file extension ".css"`。
 *
 * 所以：request.ts 只认这个零依赖的登记表；真正弹窗的实现由 bootstrap.ts 注册。
 */
/** 一次 HTTP 失败的形状（由请求层填，传给弹窗实现）。 */
export interface HttpFailureInput {
  /** 响应体（没有响应时为 undefined）。 */
  body?: unknown;
  /** 错误对象自带的 message（axios 的 "timeout of 30000ms exceeded" 等）。 */
  message?: string;
  /** HTTP 状态码（网络层失败时为 undefined）。 */
  status?: number;
}

type HttpErrorHandler = (failure: HttpFailureInput) => void;

let handler: HttpErrorHandler | null = null;

/** 由 bootstrap.ts 注册（值 = http-error-toast 的 scheduleHttpErrorToast）。 */
export function setHttpErrorHandler(fn: HttpErrorHandler | null): void {
  handler = fn;
}

/**
 * 请求层拿到 HTTP 失败时调用；没注册（例如单测环境）就静默跳过。
 *
 * ⚠️ 实现方（`scheduleHttpErrorToast`）是**延后一个宏任务**再弹：
 * 页面随后自己 `ElMessage.error(...)` 的话会「认领」这次失败，全局这条就让位。
 */
export function notifyHttpError(failure: HttpFailureInput): void {
  handler?.(failure);
}
