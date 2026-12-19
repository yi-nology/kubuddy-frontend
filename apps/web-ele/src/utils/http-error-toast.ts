/**
 * 403「权限不足」结构化提示（对齐原版 v4.3.7.3 的 `qxe(e)` + `Gxe(e)` + `Wxe(e)`）。
 *
 * 原版行为（clean-room 实测：43 上 kb-orig 30895 的 `assets/js/index-0TLyv65N.js`
 * 的 `uv(e)` → `case 403: qxe(r)`）：
 *
 *   403 弹 **warning** 类型 ElMessage（`grouping: true`、`duration: 8000`、`showClose: true`），
 *   内容是一个 div > p（`line-height: 22px`）里的一句权限说明。**同键 2 秒去重**，
 *   键 = `[scopeType, cluster, namespace, apiGroup, resource, verb].join('|')`
 *   （去重表 > 50 条时整体清空）。
 *
 *   文案（`Gxe(e)`，e = 响应体）：
 *     1. `data.required.resource` 存在 ⇒ 拼（`Wxe`）：
 *        你的账号没有执行此操作的权限。需要{作用域}{apiGroup}/{resource} {动词}权限
 *        {等价注}，请联系管理员在「认证管理 → 角色」中为你的角色添加。
 *        · 作用域（`jxe`）：
 *            scopeType==='kuboard' ⇒ 「Kuboard 作用域的 」（复刻品牌口径 ⇒
 *              「KuBuddy 作用域的 」，见 pkg/middleware/permission_deny.go 头注）；
 *            'namespace' ⇒ 集群「{集群名}」/ 名称空间「{ns}」的（无集群名：「名称空间的」）;
 *            'cluster'   ⇒ 集群「{集群名}」的（无集群名：「集群作用域的」）；
 *            其它 ⇒ 空串。
 *        · 集群名（`Kxe`）：原版读全局 store 的 `clusterNames[uid]`，**查不到回落 uid 本身**。
 *          复刻端由 store/cluster.ts 拉集群列表时写进 utils/cluster-names.ts。
 *        · 动词（`Jx`）：get→查看 / list→查看列表 / create→创建 / update→修改 / delete→删除；
 *          未列出的原样输出。
 *        · 等价注：`aliasResource` 存在时拼
 *          「（该操作等价于 {apiGroup}/{aliasResource} 的 {aliasVerb 动词}权限）」。
 *     2. 无 required，但 `message` 是非空字符串且**不是原生 K8s Status 体**
 *        （`kind==='Status' || typeof reason === 'string'`）⇒ 直接用 message.trim()。
 *     3. 都没有 ⇒「你的账号没有执行此操作的权限。请联系管理员在「认证管理 → 角色」中为
 *        你的角色添加对应权限。」
 *
 * ⚠️ 为什么本轮只做 403：
 *   原版还有一层对所有 HTTP 状态码的「标题 + message: 正文」错误 toast（`ra(e,t)` +
 *   `uv(e)` 的 switch，见台账 ISSUE-067 —— 2026-11-28 在**旧 SPA** 上修过，vben 重写版
 *   从未移植 ⇒ 43 实测 404/500/403 三种伪造响应，原版 10/10/10 帧有提示、复刻 0/0/0）。
 *   404/500 那一层**不能**直接补：复刻各页面自己 catch 后 `ElMessage.error(err.message)`
 *   有 128 处 ⇒ 直接补全局层会**双弹**。403 不同：复刻的 403 目前完全静默（列表页
 *   `catch {}` 吞掉），所以这一层是纯增量、无重复。
 *
 *   另：`required` 的**响应体**后端早就有了（pkg/middleware/permission_deny.go，
 *   ISSUE-131 已对齐 16/16 矩阵）；缺的只是前端展示这一层。
 */
import { h } from 'vue';

import { ElMessage } from '#/adapter/element-plus';

import { clusterNameOf } from './cluster-names';
import {
  isLocalErrorToastClaimed,
  runAsGlobalToast,
} from './error-toast-claim';

/** 403 响应体里 `data.required` 的形状（对齐 pkg/middleware/permission_deny.go）。 */
export interface RequiredPermission {
  aliasResource?: string;
  aliasVerb?: string;
  apiGroup?: string;
  cluster?: string;
  namespace?: string;
  resource?: string;
  scopeType?: string;
  verb?: string;
}

/** 动作 → 中文（原版 Hxe）。 */
const VERB_LABEL: Record<string, string> = {
  get: '查看',
  list: '查看列表',
  create: '创建',
  update: '修改',
  delete: '删除',
};

/** 原版 `Uxe`：同键去重窗口（毫秒）。 */
const DEDUPE_WINDOW_MS = 2000;

const recent = new Map<string, number>();

function verbLabel(verb?: string): string {
  return verb ? (VERB_LABEL[verb] ?? verb) : '';
}

/** 原版 `Xx(e)`：`apiGroup/resource`（有一段为空时不留斜杠）。 */
function groupResource(req: { apiGroup?: string; resource?: string }): string {
  return [req.apiGroup, req.resource].filter(Boolean).join('/');
}

/** 原版 `jxe(e)`：作用域短语。 */
function scopePhrase(req: RequiredPermission): string {
  if (req.scopeType === 'kuboard') return 'KuBuddy 作用域的 ';
  const cluster = req.cluster ? clusterNameOf(req.cluster) : '';
  if (req.scopeType === 'namespace') {
    const ns = req.namespace ? `名称空间「${req.namespace}」` : '名称空间的';
    return cluster ? `集群「${cluster}」/ ${ns}的 ` : `${ns}的 `;
  }
  if (req.scopeType === 'cluster') {
    return cluster ? `集群「${cluster}」的 ` : '集群作用域的 ';
  }
  return '';
}

/** 原版 `Wxe(e)`：按 required 拼完整权限说明。 */
export function forbiddenTextFromRequired(req: RequiredPermission): string {
  const res = groupResource(req);
  const verb = verbLabel(req.verb);
  const scope = scopePhrase(req);
  const alias = req.aliasResource
    ? groupResource({ ...req, resource: req.aliasResource })
    : '';
  const aliasNote = alias
    ? `（该操作等价于 ${alias} 的 ${verbLabel(req.aliasVerb)}权限）`
    : '';
  return `你的账号没有执行此操作的权限。需要${scope}${res} ${verb}权限${aliasNote}，请联系管理员在「认证管理 → 角色」中为你的角色添加。`;
}

/** 原版 `Gxe(e)`：先 required，再 message，最后兜底。 */
export function forbiddenMessage(body: any): string {
  const req = body?.data?.required as RequiredPermission | undefined;
  if (req && typeof req === 'object' && req.resource) {
    return forbiddenTextFromRequired(req);
  }
  const isStatusBody =
    body?.kind === 'Status' || typeof body?.reason === 'string';
  if (
    !isStatusBody &&
    typeof body?.message === 'string' &&
    body.message.trim()
  ) {
    return body.message.trim();
  }
  return '你的账号没有执行此操作的权限。请联系管理员在「认证管理 → 角色」中为你的角色添加对应权限。';
}

/**
 * 全局 HTTP 错误提示（对齐原版 v4.3.7.3 的 `uv(e)` / `ra(e,t)` / `DB(e)` / `zxe(e)`）。
 *
 * 原版逐字（`assets/js/index-0TLyv65N.js`，镜像 v4.3.7.3，本地 `/tmp/kbpub/public/assets/js`）：
 *
 *   rejected 拦截器：`const a = n.config?.ignoreError;`
 *     `!a && timeout ⇒ Rn.error('请求超时！请您稍后重试')`
 *     `!a && 'Network Error' ⇒ Rn.error('网络错误！请您稍后重试')`
 *     `r && !a ⇒ uv(n)`（r = n.response，未忽略 ⇒ 按状态码弹）
 *   `uv(e)`：
 *     `zxe(e)`（status ∈ [400,413,414,431] 且响应体不是 `{code:number}`）⇒
 *       「请求过大：筛选范围超出服务端 / 反向代理的请求长度上限，请减少同时选择的命名空间。 」
 *     然后 switch(status)：400 请求失败！/ 401 登出（无 toast）/ 403 权限 warning /
 *       404 你所访问的资源不存在！/ 405 请求方式错误！/ 408 请求超时！/
 *       409 `DB(e)` ? 「对象已被其他操作修改，请刷新页面后重新编辑。」: 请求失败！/
 *       413 请求内容过大！/ 414 请求地址过长！/ 429 请求过于频繁，请稍后重试！/
 *       431 请求头过大！/ 500 服务异常！/ 502 网关错误！/ 503 服务不可用！/
 *       504 网关超时！/ default 请求失败！
 *     （标题的**尾空格**是原版原文：`ra(r,'服务异常！ ')`。）
 *   `ra(e,t)`：`ElMessage({ message: h('div', [p(标题, 粗斜体+Qx 字体), e.message && p('message: ' + e.message)]),
 *     grouping: true, type: 'error', duration: 6000, showClose: true })`
 *     `Qx = "font-family: Consolas, Menlo, 'Bitstream Vera Sans Mono', Monaco, '微软雅黑', monospace !important"`
 *   `DB(e)`：409 冲突判定 —— `e.message` 含 `the object has been modified`（不分大小写），
 *     或 `(e.response ?? e).status === 409` 且 `data.reason === 'Conflict' || data.kind === 'Status'`
 *     或 `/the object has been modified/i.test(data.message)`。
 *
 * ⚠️ 复刻端的**防双弹**机制（与原版「69 处手动 ignoreError」不同）：
 *   复刻有 157 处页面级 `ElMessage.error(...)`，逐点手改容易漏 ⇒ 改成
 *   「**默认全局提示 + 局部认领**」：请求失败先记下时间、延后一个宏任务再弹；
 *   这段时间里页面自己弹过 `ElMessage.error` 就在 `error-toast-claim.ts` 里记一笔，
 *   全局这条就**让位不弹**。这样最终用户仍然只看到一条提示。
 *   仍可用 `config.ignoreError = true` 显式关闭（与原版同名开关，便于逐点精确控制）。
 */
const QX_FONT =
  "font-family: Consolas, Menlo, 'Bitstream Vera Sans Mono', Monaco, '微软雅黑', monospace !important";

/** 原版 `ra(e,t)` 的两个 `p` 的样式。 */
const TITLE_STYLE = `font-weight: bolder; line-height: 28px;${QX_FONT}`;
const LABEL_STYLE = `font-weight: bolder;${QX_FONT}`;

/** `uv(e)` 里除 401/403/409 特判之外的「状态码 → 标题」。标题的尾空格是原版原文。 */
const STATUS_TITLES: Record<number, string> = {
  400: '请求失败！ ',
  404: '你所访问的资源不存在！ ',
  405: '请求方式错误！ ',
  408: '请求超时！ ',
  409: '请求失败！ ',
  413: '请求内容过大！ ',
  414: '请求地址过长！ ',
  429: '请求过于频繁，请稍后重试！ ',
  431: '请求头过大！ ',
  500: '服务异常！ ',
  502: '网关错误！ ',
  503: '服务不可用！ ',
  504: '网关超时！ ',
};

/** 原版 `zxe` 里会命中「请求过大」的状态码。 */
const TOO_LARGE_STATUSES = new Set([400, 413, 414, 431]);

/** 原版 `zxe` 的兜底文案（尾空格是原版原文）。 */
export const TOO_LARGE_TITLE =
  '请求过大：筛选范围超出服务端 / 反向代理的请求长度上限，请减少同时选择的命名空间。 ';

/** 原版 409 冲突时的文案（尾空格是原版原文）。 */
export const CONFLICT_TITLE = '对象已被其他操作修改，请刷新页面后重新编辑。 ';

/** 原版 `DB(e)`：这次失败是不是「对象已被修改」的 409 冲突。 */
export function isHttpConflict(error: {
  message?: unknown;
  response?: { data?: any; status?: number };
  status?: number;
}): boolean {
  if (!error) return false;
  if (
    typeof error.message === 'string' &&
    /the object has been modified/i.test(error.message)
  ) {
    return true;
  }
  const response: undefined | { data?: any; status?: number } =
    error.response ?? error;
  if (response?.status !== 409) return false;
  const data = response.data;
  if (!data || typeof data !== 'object') return false;
  return (
    data.reason === 'Conflict' ||
    data.kind === 'Status' ||
    (typeof data.message === 'string' &&
      /the object has been modified/i.test(data.message))
  );
}

/** 原版 `zxe(e)`：400/413/414/431 且响应体**不是** `{code: number}` 形状 ⇒ 「请求过大」。 */
export function isTooLargeRequest(status: unknown, body: unknown): boolean {
  if (typeof status !== 'number' || !TOO_LARGE_STATUSES.has(status)) {
    return false;
  }
  if (
    body !== null &&
    typeof body === 'object' &&
    typeof (body as { code?: unknown }).code === 'number'
  )
    return false;
  return true;
}

/** 原版 `ra(e,t)`：拼出「粗体标题 + message: 正文」的提示内容。 */
export function httpErrorToastContent(title: string, message?: string) {
  const children = [h('p', { style: TITLE_STYLE }, title)];
  if (message) {
    children.push(
      h('p', null, [
        h('span', { style: LABEL_STYLE }, 'message: '),
        h('span', null, message),
      ]),
    );
  }
  return h('div', null, children);
}

/**
 * 原版 `ra(e,t)`：弹一条错误 toast（`grouping: true` ⇒ 同文案合并，`duration: 6000`，可关）。
 */
export function showHttpErrorToast(title: string, message?: string): void {
  const options = {
    message: httpErrorToastContent(title, message),
    grouping: true,
    type: 'error' as const,
    duration: 6000,
    showClose: true,
  };
  // 在 runAsGlobalToast 里调用 ⇒ adapter 的 ElMessage 包装不会把它当「页面认领」
  runAsGlobalToast(() => ElMessage(options));
}

/** 从响应体里取 `message`（原版 `ra` 的第二行 `message: <body.message>`）。 */
function bodyMessage(body: unknown): string | undefined {
  if (body && typeof body === 'object') {
    const m = (body as { message?: unknown }).message;
    if (typeof m === 'string' && m) return m;
  }
  return undefined;
}

export interface HttpFailure {
  /** 响应体（没有响应时为 undefined）。 */
  body?: unknown;
  /** 错误对象自带的 message（axios 的 "timeout of 30000ms exceeded" 等）。 */
  message?: string;
  /** HTTP 状态码（网络层失败时为 undefined）。 */
  status?: number;
}

/**
 * 请求层拿到「已结束」的 HTTP 失败：决定弹什么。
 *
 * @returns 是否已安排弹出（401/403 由各自的处理器负责，这里返回 false）。
 */
export function notifyHttpFailure(failure: HttpFailure): boolean {
  const { body, message, status } = failure;

  // 无响应：原版读 axios error 的 message 判超时 / 网络错误
  if (typeof status !== 'number') {
    const msg = message ?? '';
    if (/timeout/i.test(msg)) {
      runAsGlobalToast(() => ElMessage.error('请求超时！请您稍后重试'));
      return true;
    }
    if (/network error/i.test(msg)) {
      runAsGlobalToast(() => ElMessage.error('网络错误！请您稍后重试'));
      return true;
    }
    return false;
  }

  // 401（会话失效，走登出）与 403（走权限 warning）不弹通用错误 toast
  if (status === 401 || status === 403) return false;

  if (isTooLargeRequest(status, body)) {
    showHttpErrorToast(TOO_LARGE_TITLE);
    return true;
  }
  if (
    status === 409 &&
    isHttpConflict({ status, response: { status, data: body } })
  ) {
    showHttpErrorToast(CONFLICT_TITLE);
    return true;
  }
  const title = STATUS_TITLES[status] ?? '请求失败！ ';
  showHttpErrorToast(title, bodyMessage(body));
  return true;
}

/**
 * 延后一个宏任务再弹全局错误提示；若这段时间里页面自己弹了错误提示就让位。
 *
 * 为什么要延后：页面一般是 `try { await api() } catch (e) { ElMessage.error(...) }`，
 * 那个 catch 在微任务里跑完 —— 定时器排到宏任务，必然在它之后。
 */
export function scheduleHttpErrorToast(failure: HttpFailure): void {
  const failedAt = Date.now();
  setTimeout(() => {
    if (isLocalErrorToastClaimed(failedAt)) return;
    notifyHttpFailure(failure);
  }, 0);
}

/** 原版 `qxe(e)`：403 warning 提示（带同键 2 秒去重）。 */
export function showForbiddenToast(body: any): void {
  const req = body?.data?.required as RequiredPermission | undefined;
  if (req && typeof req === 'object' && req.resource) {
    const key = [
      req.scopeType,
      req.cluster,
      req.namespace,
      req.apiGroup,
      req.resource,
      req.verb,
    ].join('|');
    const now = Date.now();
    const last = recent.get(key);
    if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return;
    if (recent.size > 50) recent.clear();
    recent.set(key, now);
  }
  ElMessage({
    message: h('div', null, [
      h('p', { style: 'line-height: 22px;' }, forbiddenMessage(body)),
    ]),
    grouping: true,
    type: 'warning',
    duration: 8000,
    showClose: true,
  });
}
