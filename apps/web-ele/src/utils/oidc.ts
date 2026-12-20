/**
 * OIDC 前端工具（JWT 载荷解析 + 跳转参数净化 + 令牌过期判定）。
 *
 * 真相源 = 原版 Kuboard v4.3.7.1 前端 bundle：
 *   - index-BKoGh5c-.js 里的 `$z`（JWT 载荷解析）、`KLe`（剩余有效期）、
 *     `jLe`（是否该续期）、`Jf`（站内跳转参数净化）、`aEe`（登录页自引用判定）、
 *     `ZBe`（登录后落地路径解析）、`sEe`（落地路径是否存在）。
 */
import type { Router } from 'vue-router';

/**
 * 解析 JWT 载荷（**不验签**，只取声明）。
 *
 * 为什么需要：上游判「当前用户是不是 OIDC 登录来的」用的是
 * **JWT 载荷里的 source**（原版 bundle：`$z(token)?.source === "oidc"`），
 * 不是用户信息里的 spec.source ⇒ 复刻端按同口径取。
 */
export function decodeJwtPayload(
  token?: null | string,
): null | Record<string, unknown> {
  if (!token) {
    return null;
  }
  const payload = token.split('.', 2)[1];
  if (!payload) {
    return null;
  }
  try {
    const base64 = payload.replaceAll('-', '+').replaceAll('_', '/');
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      '=',
    );
    // 上游原文：atob(r).split("").map(o => "%" + ("00" + o.charCodeAt(0).toString(16)).slice(-2)).join("")
    // ⇒ 逐字节做 percent-encoding 再 decodeURIComponent（UTF-8 安全）。
    // 这里用 Array.from + codePointAt（等价：atob 的每个字符都是 <256 的字节）。
    const json = decodeURIComponent(
      Array.from(
        atob(padded),
        (c) => `%${`00${(c.codePointAt(0) ?? 0).toString(16)}`.slice(-2)}`,
      ).join(''),
    );
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 当前令牌是不是 OIDC 登录得到的（JWT payload.source === 'oidc'）。 */
export function isOidcToken(token?: null | string): boolean {
  return decodeJwtPayload(token)?.source === 'oidc';
}

/**
 * 令牌剩余有效期（秒）；令牌无效 / 无 exp 声明 ⇒ null。
 *
 * 对齐上游 `KLe`：`exp - floor(now/1000)`。
 */
export function tokenExpiresInSeconds(token?: null | string): null | number {
  const payload = decodeJwtPayload(token);
  if (!payload) {
    return null;
  }
  const exp = payload.exp;
  if (typeof exp !== 'number') {
    return null;
  }
  return exp - Math.floor(Date.now() / 1000);
}

/**
 * 是否到了该静默续期的点：剩余有效期 < 阈值 + 偏移。
 *
 * 对齐上游 `jLe`（`r < t + ULe`，ULe = 30s 偏移）。
 */
export function shouldRefreshToken(
  token: null | string = null,
  thresholdSeconds: number,
  skewSeconds = 30,
): boolean {
  const remaining = tokenExpiresInSeconds(token);
  if (remaining === null) {
    return false;
  }
  return remaining < thresholdSeconds + skewSeconds;
}

/**
 * 站内跳转参数净化（对齐上游 `Jf`）。
 *
 * 上游原文（逐字语义）：
 * ```js
 * function Jf(e) {
 *   if (typeof e !== "string") return null;
 *   const t = e.trim();
 *   return (!t || !t.startsWith("/") || t.startsWith("//") ||
 *           t.startsWith("/\\") || /[\u0000-\u001f\u007f]/.test(t) ||
 *           aEe(t)) ? null : t;
 * }
 * function aEe(e) {
 *   const t = e.split(/[?#]/, 1)[0].toLocaleLowerCase();
 *   return t === "/login" || t.startsWith("/login/");
 * }
 * ```
 *
 * 逐条对应：
 *   1. 必须是字符串；
 *   2. 先 trim；
 *   3. 必须以 "/" 开头（⇒ 拒掉 http://evil.com 这类绝对地址）；
 *   4. 不得以 "//" 开头（协议相对地址）；
 *   5. 不得以 "/\\" 开头（Windows  UNC / 反斜杠绕过）；
 *   6. 不得含控制字符（\u0000-\u001f / \u007f）；
 *   7. 不得指回登录页本身（防重定向环）。
 */
export function sanitizeRedirect(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith('/')) {
    return '';
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '';
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return '';
  }
  const path = trimmed.split(/[?#]/, 1)[0]?.toLocaleLowerCase() ?? '';
  if (path === '/login' || path.startsWith('/login/')) {
    return '';
  }
  return trimmed;
}
/** 登录后落地路径的解析结果（对齐上游 ZBe 的返回结构）。 */
export interface LoginRedirect {
  /** 要跳转的路径。 */
  path: string;
  /** 是否因为目标不可访问而回落到默认页（上游会提示「无权访问…」）。 */
  fallback: boolean;
}

/**
 * 解析登录后要去的路径（对齐上游 `ZBe(router, to, defaultPath)`）。
 *
 * 上游原文语义：
 *   - 净化后的 to 为空 ⇒ 落默认首页（不提示）；
 *   - to 能解析出**非 404** 的路由 ⇒ 跳它；
 *   - 否则 ⇒ 落默认首页，并提示「无权访问您刚才打开的页面，已返回首页」。
 *
 * ⚠️ 与上游同 limitation：K8s 资源页等**动态路由在登录前尚未注册** ⇒
 * resolve 会落到 404 ⇒ 同样回落首页（上游一模一样，不是复刻端独有的缺陷）。
 */
export function resolveLoginRedirect(
  router: Router,
  raw: unknown,
  defaultPath: string,
): LoginRedirect {
  const target = sanitizeRedirect(raw);
  if (!target) {
    return { fallback: false, path: defaultPath };
  }
  try {
    const matched = router.resolve(target)?.matched;
    if (!matched || matched.length === 0) {
      return { fallback: true, path: defaultPath };
    }
    const last = matched[matched.length - 1];
    if (!last) {
      return { fallback: true, path: defaultPath };
    }
    // 上游判据是 meta.isNotFound !== true；复刻端的 404 路由名是
    // FallbackNotFound（没有 isNotFound 这块 meta）⇒ 两个口径都判。
    if (last.meta?.isNotFound === true || last.name === 'FallbackNotFound') {
      return { fallback: true, path: defaultPath };
    }
    return { fallback: false, path: target };
  } catch {
    return { fallback: true, path: defaultPath };
  }
}
