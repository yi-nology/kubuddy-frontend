import { listUsers } from '#/api/core/auth';
import { requestClient } from '#/api/request';
import { OIDC_LOGIN_URL_DEFAULT } from '#/constants/oidc';

/**
 * OIDC 单点登录（对齐上游 Kuboard v4.3.7.1 auth/oidc 模块）。
 *
 * 上游真相源：
 *   - cn/kuboard/auth/oidc/OidcLoginController.java:82-226
 *     （login-start / callback / finish / logout 四条）；
 *   - cn/kuboard/auth/UserController.java:81-85（prebind-oidc）；
 *   - cn/kuboard/auth/model/KuboardOidcPrebindRequest.java
 *     （email 必填 / ≤180 / @Email；fullName 可选 / ≤120）；
 *   - 原版 SPA bundle：LoginForm-Cj97bi5r.js（登录表单的 OIDC 入口）、
 *     index-DtXdn2mk.js（落地页 /login/oidc-callback 读 #token=）。
 *
 * ⚠️ 域名段用 **kuboard.cn**（与本前端其它模块惯用的 kubuddy.cn 不同）：
 *   1. 上游把 IdP 的 redirect_uri 硬编码成
 *      `<frontendOrigin>/api/anonymous.kuboard.cn/v4/oidc/callback`
 *      （OidcLoginController.java:94）⇒ 整条 OIDC 链必须同段；
 *   2. 原版实例**只注册 kuboard.cn**：实测 19080 的
 *      `/api/anonymous.kubuddy.cn/v4/login-config` 落进鉴权兜底返 401，
 *      而 kuboard.cn 版返 200 ⇒ 用 kubuddy.cn 会与上游不一致。
 */

/**
 * 登录配置（对应上游 anonymous/login-config 的 data）。
 *
 * 字段与顺序对齐复刻端后端 `biz/service/anonymous.go:getLoginConfig`
 * （= 上游 AnonymousController.getLoginConfig 的 LinkedHashMap 顺序）。
 * 上游**前端**还会读 oidcTrustIdpMfa / oidcRequireMfa / oidcAcrValuesForMfa /
 * oidcAuthTimeMaxAgeSeconds 四个字段，但上游后端**并不返回**它们
 * （⇒ 前端读到 undefined ⇒ 落到默认值）⇒ 这里不声明，避免假装有。
 */
export interface LoginConfig {
  /** 是否启用 MFA。 */
  enableMfa?: boolean;
  /** 是否强制绑定 MFA。 */
  mfaBindRequired?: boolean;
  /** 是否启用 MFA 恢复码。 */
  mfaRecoveryCodesEnabled?: boolean;
  /** 是否启用 OIDC 单点登录。 */
  enableOidc?: boolean;
  /** 是否启用用户仓库 webhook 登录。 */
  enableUserRepositoryWebhook?: boolean;
  /** 用户仓库 webhook 地址。 */
  userRespositoryWebhookUrl?: string;
  /** 是否隐藏「用户不存在」类异常。 */
  hideUserNotFoundExceptions?: boolean;
  /** 初始口令有效天数。 */
  initPasswordValidDays?: number;
  /** 修改口令有效天数。 */
  modifyPasswordValidDays?: number;
  /** 会话超时（分钟）。 */
  sessionTimeoutInMinutes?: number;
  /** 是否允许多处登录。 */
  allowMultipleLogins?: boolean;
  /** OIDC 按钮上的展示名（上游默认 "OIDC"）。 */
  oidcDisplayName?: string;
  /** OIDC 登录入口 URL（上游默认 "/api/anonymous.kuboard.cn/v4/oidc/login-start"）。 */
  oidcLoginUrl?: string;
  /** 是否启用静默续期。 */
  oidcSilentRefreshEnabled?: boolean;
  /** 静默续期阈值（秒）。 */
  oidcSilentRefreshThresholdSeconds?: number;
  /** 是否开放 Swagger。 */
  swaggerEnabled?: boolean;
}

/** OIDC 登出结果（对应上游 OidcLoginController.OidcLogoutResult）。 */
export interface OidcLogoutResult {
  /** IdP 的 end_session_endpoint 跳转 URL（拼不出来时字段缺席）。 */
  idpLogoutUrl?: string;
  /** 本次会话的令牌 ID。 */
  jti?: string;
}

/** OIDC 预绑定请求体（对应上游 KuboardOidcPrebindRequest）。 */
export interface OidcPrebindRequest {
  /** 用户 email（必填；后端 trim + lower-case 归一化）。 */
  email: string;
  /** 可选显示名（首次 OIDC 登录后会被 IdP claims 的 name 覆盖）。 */
  fullName?: string;
}

/**
 * 登录配置（GET /api/anonymous.kuboard.cn/v4/login-config）。
 *
 * 上游匿名可读；未配置 OIDC 时响应里**没有** oidcDisplayName / oidcLoginUrl
 * （原版 AnonymousController.getLoginConfig 只在 enableOidc 时输出这两项）。
 */
export function getLoginConfig() {
  return requestClient.get<LoginConfig>(
    '/api/anonymous.kuboard.cn/v4/login-config',
  );
}

/**
 * 拼 OIDC 登录入口 URL（**带 origin**）。
 *
 * 上游 LoginForm 的点击处理逐字（LoginForm-Cj97bi5r.js）：
 * ```js
 * const o = oidcLoginUrl;
 * const v = o.includes("?") ? "&" : "?";
 * const n = `${o}${v}origin=${encodeURIComponent(window.location.origin)}`;
 * window.location.assign(n);
 * ```
 * ⇒ 只带 origin 一个参数（**不带** requireMfa / redirect；
 * redirect 走 sessionStorage，落地页再取）。
 */
export function oidcLoginStartUrl(origin: string, loginUrl?: string) {
  const base = loginUrl || OIDC_LOGIN_URL_DEFAULT;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}origin=${encodeURIComponent(origin)}`;
}

/**
 * OIDC 静默续期（POST /api/auth.kuboard.cn/v4/oidc/silent-refresh，需 JWT）。
 *
 * 上游语义：能续期才返回新令牌；**不能续期时 data 为 null 且不报错**
 * （实测 19080：200 {"code":200,"timestamp":"..."}，整个 data 键缺席）。
 */
export function oidcSilentRefresh() {
  return requestClient.post<null | { accessToken?: string }>(
    '/api/auth.kuboard.cn/v4/oidc/silent-refresh',
  );
}

/**
 * OIDC 登出（POST /api/auth.kuboard.cn/v4/oidc/logout，需 JWT）。
 *
 * 上游语义：删除 OIDC 会话行并返回 IdP 登出 URL（拼不出来时该字段缺席）。
 */
export function oidcLogout() {
  return requestClient.post<OidcLogoutResult>(
    '/api/auth.kuboard.cn/v4/oidc/logout',
  );
}

/**
 * 预创建 OIDC 占位用户（POST /api/auth.kuboard.cn/v4/users/prebind-oidc）。
 *
 * ⚠️ **请求体是扁平的 `{email, fullName}`**，不是 `{kuboardOidcPrebindRequest:{...}}`。
 *
 * 上游生成式 SDK（PrebindOidcUserDialog）发的是**包裹式**
 * （`prebindOidcUser({kuboardOidcPrebindRequest:{email,fullName}})`），但上游后端
 * `@RequestBody KuboardOidcPrebindRequest` 是**扁平**绑定 ⇒ 包裹式会被 Spring 判成
 * 「Invalid request content.」（实测两侧一致：19080/19090 都返 400 ProblemDetail）。
 * ⇒ 上游那个「预创建」按钮**在原版上是坏的**；复刻端必须发扁平体才真正可用。
 */
export function prebindOidcUser(data: OidcPrebindRequest) {
  return requestClient.post('/api/auth.kuboard.cn/v4/users/prebind-oidc', data);
}

/**
 * 查同 email 的 OIDC 用户（预绑定提交前的查重）。
 *
 * 对齐上游 PrebindOidcUserDialog 的查重口径：
 * ```js
 * const list = (await listUser({source:"oidc", name:v, pageSize:5})).data?.data?.list || [];
 * const hit = list.filter(u => u.spec?.email?.toLowerCase() === v);
 * ```
 *
 * ⚠️ 服务端的 `name` 过滤是 **username LIKE %name%**（上游 UserService.java:308-310），
 * 不是 email ⇒ 上游这层「占位行已存在」的提示对 username 为空的占位行**不会命中**
 * （占位行的 username 恒为 NULL）⇒ 真正的兜底是后端的幂等分支。
 * 这里保持与上游一致，不擅自改成 email 过滤。
 */
export async function findOidcUserByEmail(email: string) {
  const page = await listUsers({
    name: email,
    pageSize: 5,
    source: 'oidc',
  });
  const list = page?.list ?? [];
  const target = list.find(
    (u) => (u?.spec?.email ?? '').toLowerCase() === email,
  );
  return target ?? null;
}

/** OIDC finish 的响应（对齐后端 `KuboardLoginResponse` 的三个字段）。 */
export interface OidcFinishResult {
  /** 签发的 Kuboard 访问令牌。 */
  accessToken?: string;
  /** 令牌 id（复刻侧恒为空串，保持字段存在以对齐形态）。 */
  tokenId?: string;
  /** 剩余 MFA 恢复码数（OIDC 登录恒为 0）。 */
  mfaRecoveryCodesRemaining?: number;
}

/**
 * SPA 侧完成 OIDC 登录（POST /api/anonymous.kuboard.cn/v4/oidc/finish）。
 *
 * 与 `/oidc/callback` 的分工（上游 OidcLoginController）：
 *   - `callback`：IdP 的 redirect_uri 指向**后端**时用 —— 后端 302 到
 *     `<origin>/login/oidc-callback#token=<jwt>`，前端只读 URL 片段；
 *   - `finish`：redirect_uri 指向**前端**时用 —— 浏览器带着 `code`+`state`
 *     落在前端页面上，由前端 POST 到这里换 token（本函数）。
 *
 * 参数走 **query**（后端 `@RequestParam code/state`，都是必填）。
 * 未配置 IdP ⇒ 503 `oidc_not_configured`；state 无效 ⇒ 400 `state_invalid`。
 */
export function oidcFinish(params: { code: string; state: string }) {
  return requestClient.post<OidcFinishResult>(
    '/api/anonymous.kuboard.cn/v4/oidc/finish',
    undefined,
    { params },
  );
}
