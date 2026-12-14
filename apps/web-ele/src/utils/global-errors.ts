/**
 * 全局错误兜底（Vue 运行时 / 未处理的 Promise / 未捕获脚本错误 / 路由错误）。
 *
 * 为什么必须有：本仓此前**一处全局兜底都没有** —— 没有 `app.config.errorHandler`，
 * 也没有 `unhandledrejection` 监听。后果是任何组件里漏 catch 的异常
 * （尤其是 `onClick` 里 `void someAsync()` 这种）**彻底静默**：
 * 用户看到的是"点了没反应"，控制台里连一条记录都没有。
 *
 * 三件事，按顺序：
 *   1. **记日志**（永远做，带组件名与调用栈，进环形缓冲）；
 *   2. **同一错误只提示一次**（WeakSet 去重 + 同文案 5s 节流）；
 *   3. **不吞异常**：只记录与提示，不 `preventDefault` 浏览器默认行为、
 *      不改变原有错误传播（Vue 的错误仍会按官方规则打到 console）。
 *
 * ⚠️ 与页面内既有 `ElMessage.error` 的关系：页面自己 catch 掉的错误**不会**
 * 流到这里（错误被 handle 了就不算未处理）；只有真正漏网的才会弹提示，
 * 因此不会和现有 133 处显式提示重复。
 */
import type { App, ComponentPublicInstance } from 'vue';
import type { Router } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';

import { createLogger, describeError } from './logger';

const log = createLogger('app.error');

/** 同一条文案的最短重复提示间隔。 */
const SURFACE_THROTTLE_MS = 5000;

/** 已经提示过的错误对象（同一个 error 实例被多处上报时只提示一次）。 */
const surfaced = new WeakSet<object>();

let lastSurfaceAt = 0;
let lastSurfaceText = '';
/** 是否已安装（installGlobalErrorHandlers 幂等）。 */
let installed = false;

/**
 * 把底层错误文案翻成用户能看懂的一句话。
 *
 * 只翻几种**确定性**的传输层说法；业务文案（后端 message）原样透出 ——
 * 后端文案本来就是写给用户看的，改写只会丢信息。
 */
function toUserText(message: string): string {
  if (/network error/i.test(message)) {
    return '网络连接失败，请检查网络后重试';
  }
  if (/timeout/i.test(message)) {
    return '请求超时，请稍后重试';
  }
  if (/^HTTP 5\d\d$/.test(message)) {
    return `服务端异常（${message}），请稍后重试`;
  }
  if (/^HTTP 4\d\d$/.test(message)) {
    return `请求被拒绝（${message}）`;
  }
  return message || '发生未知错误';
}

/**
 * 向用户提示一次错误（带去重与节流）。绝不抛异常。
 */
export function surfaceError(error: unknown): void {
  try {
    if (error && typeof error === 'object') {
      const key = error as object;
      if (surfaced.has(key)) return;
      surfaced.add(key);
    }

    const { message } = describeError(error);
    const text = toUserText(message);
    const now = Date.now();
    if (text === lastSurfaceText && now - lastSurfaceAt < SURFACE_THROTTLE_MS) {
      return;
    }
    lastSurfaceAt = now;
    lastSurfaceText = text;

    ElMessage.error(text);
  } catch {
    // 提示失败（例如应用尚未挂载）不影响错误记录
  }
}

/**
 * 浏览器自带的**良性通知**（不是应用缺陷）⇒ 不记成 error。
 *
 * 例：Chrome 在「测量 → 观察 → 再布局」的循环里抛
 * "ResizeObserver loop completed with undelivered notifications."，
 * 页面功能完全不受影响，只是控制台多一条。
 * 原版没有这层兜底、也就不会有这类噪声 ⇒ 复刻侧同样不该把它算成错误。
 */
const BENIGN_BROWSER_NOTICES = [/^ResizeObserver loop/i];

function isBenignBrowserNotice(message?: string): boolean {
  if (!message) return false;
  return BENIGN_BROWSER_NOTICES.some((re) => re.test(message));
}

/** 组件名（拿不到就退回 'unknown'）。 */
function componentName(instance: ComponentPublicInstance | null): string {
  const options = (instance as any)?.$options;
  const name = options?.name ?? options?.__name;
  return typeof name === 'string' && name ? name : 'unknown';
}

export interface GlobalErrorHandlerOptions {
  /** 路由实例（用于 `router.onError`）。 */
  router?: Router;
}

/**
 * 安装全局错误兜底。幂等：重复调用只有第一次生效。
 */
export function installGlobalErrorHandlers(
  app: App,
  options: GlobalErrorHandlerOptions = {},
): void {
  if (installed) {
    log.warn('全局错误兜底已安装过，忽略重复调用');
    return;
  }
  installed = true;

  // Vue 组件内未捕获的异常
  app.config.errorHandler = (error, instance, info) => {
    log.error('Vue 运行时错误', {
      component: componentName(instance as ComponentPublicInstance | null),
      error,
      info,
    });
    surfaceError(error);
  };

  // Vue 警告（仅开发态；生产构建里 Vue 会剥掉警告，这里只是让它们进缓冲）
  if (import.meta.env.DEV) {
    app.config.warnHandler = (message, _instance, trace) => {
      log.warn('Vue 警告', { message, trace });
    };
  }

  // 未处理的 Promise 拒绝（async 事件处理器最常见的漏网点）
  if (typeof window !== 'undefined') {
    window.addEventListener('unhandledrejection', (event) => {
      log.error('未处理的 Promise 拒绝', { reason: (event as any)?.reason });
      surfaceError((event as any)?.reason);
    });

    window.addEventListener('error', (event) => {
      const target = event.target as any;
      // 资源加载失败（img/script/link）没有 message，只有 target —— 单独归一类，
      // 这类错误提示用户没有意义（页面通常自己会降级），只有记录价值。
      if (!event.message && target?.tagName) {
        log.warn('资源加载失败', {
          src: target.src ?? target.href,
          tag: target.tagName,
        });
        return;
      }
      // 浏览器良性通知（ResizeObserver 循环等）不是应用缺陷 ⇒ 降级为 debug、不提示用户。
      // 口径：原版没有这层兜底，不会有这类噪声（2026-12-14 页面回归实测发现）。
      if (isBenignBrowserNotice(event.message)) {
        log.debug('浏览器通知（已忽略）', {
          file: event.filename,
          message: event.message,
        });
        return;
      }
      log.error('未捕获的脚本错误', {
        column: event.colno,
        error: event.error,
        file: event.filename,
        line: event.lineno,
        message: event.message,
      });
      if (event.error) {
        surfaceError(event.error);
      }
    });
  }

  // 路由级错误：动态路由生成、导航守卫抛错、chunk 加载失败
  options.router?.onError((error, to) => {
    log.error('路由错误', { error, to: (to as any)?.fullPath });
    surfaceError(error);
  });

  log.debug('全局错误兜底已安装', {
    hasRouter: Boolean(options.router),
  });
}
