/**
 * OIDC 单点登录的前端常量（真相源 = 上游 Kuboard v4.3.7.1 前端）。
 *
 * 中文文案**逐字**取自上游 bundle 的 zh 语言包（LoginForm-Cj97bi5r.js 的
 * oidcError* / userSource* 资源），不自行改写。
 */

/**
 * OIDC 登录前的目标路径暂存键（sessionStorage）。
 *
 * 上游键名逐字为 `kuboard-redirect-to`（主 chunk 导出的常量 d$）——
 * 登录页写入、OIDC 落地页读取并清除。
 */
export const OIDC_REDIRECT_STORAGE_KEY = 'kuboard-redirect-to';

/**
 * 「上次登录方式」的 localStorage 键（上游 LoginForm 用它记住
 * dao / webhook / oidc 三选一，登录页默认选中上次那一项）。
 */
export const OIDC_LAST_LOGIN_SOURCE_KEY = 'kuboard-last-login-userSource';

/**
 * OIDC 登录入口 URL 的缺省值（上游 LoginForm 的 prop 缺省值同款）。
 *
 * ⚠️ 域名段必须是 kuboard.cn：上游把 IdP 的 redirect_uri 硬编码成
 * `<origin>/api/anonymous.kuboard.cn/v4/oidc/callback`。
 */
export const OIDC_LOGIN_URL_DEFAULT =
  '/api/anonymous.kuboard.cn/v4/oidc/login-start';

/**
 * OIDC 登录落地页路径。
 *
 * 上游硬编码在 redirect 里：`<origin>/login/oidc-callback#token=...`
 * （cn/kuboard/auth/oidc/OidcLoginController.java:168）⇒ 前端路由必须同路径。
 */
export const OIDC_CALLBACK_PATH = '/login/oidc-callback';

/** 登录方式（对齐上游 KuboardUserSourceEnum）。 */
export type UserSource = 'dao' | 'oidc' | 'webhook';

/** 来源选择器的分组标题（上游 userSourceLabel）。 */
export const USER_SOURCE_LABEL = '用户来源';

/** 各登录方式的中文标签（上游 userSourceDao / userSourceWebhook / oidcLogin）。 */
export const USER_SOURCE_LABELS: Record<UserSource, string> = {
  dao: '内建用户库',
  oidc: 'OIDC 登录',
  webhook: 'Webhook 用户库',
};

/** OIDC 主按钮文案模板（上游 oidcLoginBtnWithName = 「使用 {name} 登录」）。 */
export const OIDC_LOGIN_BTN_LABEL = '使用 {name} 登录';

/**
 * OIDC 错误码 → 中文文案（逐字取自上游 zh 语言包的 oidcError* 资源）。
 *
 * 错误码来自上游 OidcLoginController 的常量（:49-57）。
 */
export const OIDC_ERROR_MESSAGES: Record<string, string> = {
  code_exchange_failed:
    'IdP 拒绝了令牌交换。常见原因：IdP 中登记的回调地址与当前访问地址不一致、Client Secret 不正确、或该客户端在 IdP 侧被禁用。',
  id_token_invalid:
    'id_token 校验未通过（签名 / 签发方 / 受众 / nonce / 有效期）。请确认两个 Issuer URI 属于同一个 Realm，且服务器时间准确。',
  oidc_mfa_required: 'IdP 未完成 MFA，请到 IdP 启用 MFA 后重试。',
  oidc_mfa_stale: 'IdP MFA 认证已过期，请在 IdP 重新进行 MFA 认证。',
  oidc_not_configured: '当前 Kuboard 尚未配置 OIDC，请改用用户名密码登录。',
  oidc_origin_not_allowed:
    '当前访问 Kuboard 的地址不在 OIDC 白名单中，请联系管理员在「系统管理 → 设置 → 系统设置 → 用户登录设置 → OIDC SSO」中添加。',
  oidc_allowed_origins_not_configured:
    '已启用 OIDC 但回调白名单为空，所有 OIDC 登录都会被拒绝。请管理员先完成配置。',
  state_invalid: '登录会话已过期或被重复使用，请回到本页重新发起 OIDC 登录。',
};

/** 未知错误码的兜底文案（上游 oidcErrorInvalid）。 */
export const OIDC_ERROR_FALLBACK = 'OIDC 登录失败，请重试或联系管理员。';

/** 取 OIDC 错误码对应的文案（未知码 ⇒ 兜底文案 ＋ 原码，上游同款）。 */
export function oidcErrorMessage(code: string) {
  return OIDC_ERROR_MESSAGES[code] ?? `${OIDC_ERROR_FALLBACK}（${code}）`;
}

/* ------------------------------------------------------------------ *
 * 静默续期常量（逐字取自上游 bundle 的 GLe composable）
 * ------------------------------------------------------------------ */

/** 轮询间隔（毫秒）。上游：const HLe = 6e4。 */
export const OIDC_SILENT_REFRESH_INTERVAL_MS = 60_000;

/** 静默续期默认阈值（秒）。上游：const cb = 300。 */
export const OIDC_SILENT_REFRESH_THRESHOLD_DEFAULT = 300;

/**
 * 过期时间偏移（秒）。上游：const ULe = 30。
 *
 * 触发条件 = 剩余有效期 < 阈值 + 偏移（上游 jLe：`r < t + ULe`）。
 */
export const OIDC_SILENT_REFRESH_SKEW_SECONDS = 30;

/* ------------------------------------------------------------------ *
 * 预创建 OIDC 用户（文案逐字取自上游 zh 语言包 Qz）
 * ------------------------------------------------------------------ */

/** 入口按钮文案（上游 prebindOidcUser）。 */
export const OIDC_PREBIND_BUTTON = '+ 预创建 OIDC 用户';

/** 对话框标题（上游 prebindOidcUserTitle）。 */
export const OIDC_PREBIND_TITLE = '预创建 OIDC 用户';

/** email 字段标题（上游 prebindOidcUserEmailLabel）。 */
export const OIDC_PREBIND_EMAIL_LABEL = 'Email';

/** email 输入框占位符（上游 prebindOidcUserEmailPlaceholder）。 */
export const OIDC_PREBIND_EMAIL_PLACEHOLDER =
  'user@example.com（必须与 IdP 中 email claim 完全一致）';

/** email 必填提示（上游 prebindOidcUserEmailRequired）。 */
export const OIDC_PREBIND_EMAIL_REQUIRED = '请输入 email';

/** email 格式提示（上游 prebindOidcUserEmailInvalid）。 */
export const OIDC_PREBIND_EMAIL_INVALID = 'email 格式不正确';

/** email 警告条（上游 prebindOidcUserEmailWarning）。 */
export const OIDC_PREBIND_EMAIL_WARNING =
  '⚠️ 该 email 必须与 IdP 中该用户的 email claim 完全一致（含大小写）。用户首次 OIDC 登录后会自动匹配到此占位行；若日后用户在 IdP 中修改 email，原占位行的组绑定将失效。';

/** 显示名字段标题（上游 prebindOidcUserFullNameLabel）。 */
export const OIDC_PREBIND_FULLNAME_LABEL = '显示名';

/** 显示名输入框占位符（上游 prebindOidcUserFullNamePlaceholder）。 */
export const OIDC_PREBIND_FULLNAME_PLACEHOLDER = '可选，仅用于列表展示';

/** 提交按钮文案（上游 prebindOidcUserSubmit）。 */
export const OIDC_PREBIND_SUBMIT = '预创建';

/** 成功提示（上游 prebindOidcUserSuccess）。 */
export const OIDC_PREBIND_SUCCESS = '已预创建 OIDC 占位用户';

/** 失败提示模板（上游 prebindOidcUserFailed）。 */
export const OIDC_PREBIND_FAILED = '预创建失败：{message}';

/** 占位行已存在时的标题（上游 prebindOidcUserDuplicateTitle）。 */
export const OIDC_PREBIND_DUPLICATE_TITLE = '已存在占位用户';

/** 占位行已存在时的提示模板（上游 prebindOidcUserDuplicateWarning）。 */
export const OIDC_PREBIND_DUPLICATE_WARNING =
  'email【{email}】已存在占位用户（uid={uid}），是否继续并复用？';

/** email 被占用时的标题（上游 prebindOidcUserEmailExistsTitle）。 */
export const OIDC_PREBIND_EMAIL_EXISTS_TITLE = 'Email 被占用';

/** email 被占用时的提示模板（上游 prebindOidcUserEmailExists）。 */
export const OIDC_PREBIND_EMAIL_EXISTS =
  'email【{email}】已被 source={source} 的用户占用（uid={uid}）。如需预绑定该 OIDC 用户，请先禁用原账号。';

/** 「查看原用户」按钮文案（上游 goToUserDetail）。 */
export const OIDC_PREBIND_GO_TO_USER = '查看原用户';

/** 用户列表页「OIDC 用户」来源标签（上游 oidcUserList）。 */
export const OIDC_USER_LIST_LABEL = 'OIDC 用户';

/** 占位行的状态标签（上游 oidcUserPendingLabel）。 */
export const OIDC_USER_PENDING_LABEL = '未登录';

/** 占位行的提示（上游 oidcUserPendingTooltip）。 */
export const OIDC_USER_PENDING_TOOLTIP =
  'admin 预绑定的占位行，用户首次 OIDC 登录后会自动匹配';

/** 把 {email}/{uid}/{source}/{message} 占位符替换掉（上游 vue-i18n 同样的插值口径）。 */
export function fillOidcTemplate(
  template: string,
  values: Record<string, string | undefined>,
): string {
  return template.replaceAll(/\{(\w+)\}/g, (whole, key: string) => {
    const v = values[key];
    return v === undefined ? whole : v;
  });
}

/* ------------------------------------------------------------------ *
 * OIDC 在 IdP 侧需要登记的地址（上游 OidcGuide 展示口径）
 * ------------------------------------------------------------------ */

/**
 * 回调地址的**服务端路径**：IdP 侧登记的 redirect_uri =
 * `${origin}/api/anonymous.kuboard.cn/v4/oidc/callback`。
 *
 * 上游把这段硬编码在 OidcLoginController.java:94（不是可配项）⇒ 前端只负责展示。
 */
export const OIDC_CALLBACK_ENDPOINT =
  '/api/anonymous.kuboard.cn/v4/oidc/callback';

/**
 * backchannel logout 的**服务端路径**：IdP 侧登记的地址 =
 * `${origin}/api/anonymous.kuboard.cn/v4/oidc/backchannel-logout`。
 *
 * 上游只在管理页（OidcGuide）把它展示给管理员去 IdP 登记，前端不主动调用。
 */
export const OIDC_BACKCHANNEL_LOGOUT_ENDPOINT =
  '/api/anonymous.kuboard.cn/v4/oidc/backchannel-logout';

/** 拼出某个 origin 对应的回调地址（供管理员复制到 IdP）。 */
export function oidcCallbackUri(origin: string) {
  return `${origin.replace(/\/+$/, '')}${OIDC_CALLBACK_ENDPOINT}`;
}

/** 拼出某个 origin 对应的 backchannel logout 地址。 */
export function oidcBackchannelLogoutUri(origin: string) {
  return `${origin.replace(/\/+$/, '')}${OIDC_BACKCHANNEL_LOGOUT_ENDPOINT}`;
}
