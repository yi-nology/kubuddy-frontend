/**
 * 403 提示的「注册回调」桥（与 401 的 setUnauthorizedHandler 同一个套路）。
 *
 * 为什么不让 `api/request.ts` 直接 import `utils/http-error-toast.ts`：
 * 后者要用 `ElMessage`，而 `ElMessage` 只能从 `#/adapter/element-plus` 引，
 * 那个模块会顺带 import 一堆 element-plus 的 style/css ⇒
 * 所有 import 了 request.ts 的单测（request-client / k8s-patch / cluster-401）
 * 在 Node 里直接炸 `Unknown file extension ".css"`。
 * （2026-12-19 本轮踩过：3 个套件 0 test）。
 *
 * 所以：request.ts 只认这个零依赖的登记表；真正弹窗的实现由 bootstrap.ts 注册。
 */
type ForbiddenHandler = (body: unknown) => void;

let handler: ForbiddenHandler | null = null;

/** 由 bootstrap.ts 注册（值 = http-error-toast 的 showForbiddenToast）。 */
export function setForbiddenHandler(fn: ForbiddenHandler | null): void {
  handler = fn;
}

/** 请求层拿到 403 时调用；没注册（例如单测环境）就静默跳过。 */
export function notifyForbidden(body: unknown): void {
  handler?.(body);
}
