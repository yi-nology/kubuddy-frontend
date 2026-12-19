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
