import { requestClient } from '#/api/request';

/** 登录请求（对应 KubuddyLoginRequest）。 */
export interface LoginParams {
  password: string;
  totpCode?: string;
  userSource?: string;
  username: string;
}

/** 登录响应（对应 KubuddyLoginResponse）。 */
export interface LoginResult {
  accessToken?: string;
  mfaBindRequired?: boolean;
  mfaRecoveryCodesRemaining?: number;
  mfaRequired?: boolean;
  mfaVerified?: boolean;
  tokenId?: string;
}

/**
 * 口令 base64 编码（对齐原版前端）。
 *
 * 后端 login 接口对 password 做 base64 解码 ⇒ 直接送明文会得到
 * 500「illegal base64 data at input byte 8」。
 */
export function encodePassword(password: string): string {
  const bytes = new TextEncoder().encode(password);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCodePoint(b);
  });
  return btoa(bin);
}

/** 登录。 */
export async function loginApi(data: LoginParams) {
  return requestClient.post<LoginResult>('/api/login.kubuddy.cn/v4/login', {
    ...data,
    password: encodePassword(data.password),
    userSource: data.userSource ?? 'dao',
  });
}

/** 退出登录。 */
export async function logoutApi() {
  return requestClient.post<string>('/api/login.kubuddy.cn/v4/logout');
}

/** 密码策略。 */
export async function getPasswordPolicyApi() {
  return requestClient.get<{
    lockIntervalAfterPasswordTryCountHit: number;
    maxLength: number;
    maxPasswordRetryCount: number;
    minLength: number;
    passwordHistoryCount: number;
    requireLowerCase: boolean;
    requireNumber: boolean;
    requireSpecialChar: boolean;
    requireUpperCase: boolean;
  }>('/api/login.kubuddy.cn/v4/login-password-policy');
}

/** 用户（对应 KubuddyUser）。 */
export interface KubuddyUser {
  metadata?: {
    createTime?: string;
    name?: string;
    uid?: string;
    updateTime?: string;
  };
  spec?: {
    email?: string;
    fullName?: string;
    source?: string;
    userExpiryDate?: string;
  };
  status?: {
    accountLocked?: boolean;
    lastLoginIp?: string;
    lastLoginTime?: string;
    mfaEnabled?: boolean;
    passwordExpiryDate?: string;
    passwordTryCount?: number;
    passwordTryTime?: string;
    status?: string;
  };
}

/** 用户组。 */
export interface KubuddyUserGroup {
  metadata?: {
    createTime?: string;
    name?: string;
    uid?: string;
    updateTime?: string;
  };
  spec?: { description?: string; userIds?: string[] };
  status?: { status?: string; subjectCount?: number };
}

/** 角色。 */
export interface KubuddyRole {
  metadata?: {
    createTime?: string;
    name?: string;
    uid?: string;
    updateTime?: string;
  };
  spec?: { description?: string; rules?: any[]; scopeType?: string };
  status?: { status?: string; subjectCount?: number };
}

/** 分页信封（对应 KubuddyPage）。 */
export interface Page<T> {
  list: T[];
  pageNum: number;
  pageSize: number;
  total: number;
}

/** 授权目录节点（业务视图树的一层）。 */
export interface AuthorityNode {
  apiGroup?: string;
  children?: AuthorityNode[];
  icon?: string;
  key: string;
  resource?: string;
  scopeType?: string;
  svgicon?: string;
  title: string;
  titleEn?: string;
  verbs?: string[];
}

/** 一条权限规则。 */
export interface AuthorityRule {
  apiGroup: string;
  resource: string;
  verbs: string[];
}

/** 「拥有权限」的一条（review-access-rule 的元素）。 */
export interface AccessRule {
  derivedFromGroup?: string[];
  derivedFromRole?: string[];
  rules?: AuthorityRule[];
  scopeCluster?: string;
  scopeClusterName?: string;
  scopeNamespace?: string;
  scopeType?: string;
}

/**
 * 列出用户。
 *
 * ⚠️ 查询参数名是 **name**（不是 username）——对齐上游
 * `UserController.listUser`（`@RequestParam(value = "name") String name`，
 * 语义 = `username LIKE %name%`，见 cn/kuboard/auth/UserService.java:308-310）。
 * 后端**不认** username 这个参数 ⇒ 之前写 username 时筛选条件被静默丢弃
 * （实测：`?username=admin` 返回未筛选列表，`?name=admin` 才真的只剩 1 条）。
 */
export function listUsers(params: {
  name?: string;
  pageNum?: number;
  pageSize?: number;
  source?: string;
  status?: string;
  uid?: string;
}) {
  return requestClient.get<Page<KubuddyUser>>('/api/auth.kubuddy.cn/v4/users', {
    params,
  });
}

/** 列出用户组（列表页走 /group，/user-group 是成员关联接口）。 */
export function listUserGroups(params: {
  name?: string;
  pageNum?: number;
  pageSize?: number;
}) {
  return requestClient.get<Page<KubuddyUserGroup>>(
    '/api/auth.kubuddy.cn/v4/group',
    { params },
  );
}

/** 列出角色。 */
export function listRoles(params: {
  name?: string;
  pageNum?: number;
  pageSize?: number;
}) {
  return requestClient.get<Page<KubuddyRole>>('/api/auth.kubuddy.cn/v4/role', {
    params,
  });
}

/* ------------------------------------------------------------------ *
 * 写操作（后端已具备，前端补齐后才是「可用」的 auth 面）
 * ------------------------------------------------------------------ */

/** 新建用户。 */
export function createUser(data: Record<string, any>) {
  return requestClient.post<KubuddyUser>('/api/auth.kubuddy.cn/v4/users', data);
}

/** 修改用户。 */
export function updateUser(uid: string, data: Record<string, any>) {
  return requestClient.put<KubuddyUser>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}`,
    data,
  );
}

/** 批量删除用户。 */
export function deleteUsers(uids: string[]) {
  return requestClient.delete<any>('/api/auth.kubuddy.cn/v4/users', {
    params: { uid: uids },
  });
}

/** 重置用户的 MFA 绑定。 */
export function resetUserMfa(uid: string) {
  return requestClient.post<any>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}/reset-mfa`,
  );
}

/** 解锁账号。 */
export function unlockUser(uid: string) {
  return requestClient.post<any>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}/unlock`,
  );
}

/** 重置口令。 */
export function resetUserPassword(uid: string, data: Record<string, any>) {
  return requestClient.post<any>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}/reset-password`,
    data,
  );
}

/** 新建用户组。 */
export function createUserGroup(data: Record<string, any>) {
  return requestClient.post<KubuddyUserGroup>(
    '/api/auth.kubuddy.cn/v4/group',
    data,
  );
}

/** 修改用户组。 */
export function updateUserGroup(uid: string, data: Record<string, any>) {
  return requestClient.put<KubuddyUserGroup>(
    `/api/auth.kubuddy.cn/v4/group/${encodeURIComponent(uid)}`,
    data,
  );
}

/** 批量删除用户组。 */
export function deleteUserGroups(uids: string[]) {
  return requestClient.delete<any>('/api/auth.kubuddy.cn/v4/group', {
    params: { uid: uids },
  });
}

/** 新建角色。 */
export function createRole(data: Record<string, any>) {
  return requestClient.post<KubuddyRole>('/api/auth.kubuddy.cn/v4/role', data);
}

/** 修改角色（含保存授权：spec.rules）。 */
export function updateRole(uid: string, data: Record<string, any>) {
  return requestClient.put<KubuddyRole>(
    `/api/auth.kubuddy.cn/v4/role/${encodeURIComponent(uid)}`,
    data,
  );
}

/** 批量删除角色。 */
export function deleteRoles(uids: string[]) {
  return requestClient.delete<any>('/api/auth.kubuddy.cn/v4/role', {
    params: { uid: uids },
  });
}

/** 用户-用户组绑定列表。 */
export function listUserGroupBindings(params: {
  groupId?: string;
  pageNum?: number;
  pageSize?: number;
  userId?: string;
}) {
  return requestClient.get<Page<any>>('/api/auth.kubuddy.cn/v4/user-group', {
    params,
  });
}

/** 新增用户-用户组绑定。 */
export function bindUserGroup(data: Record<string, any>) {
  return requestClient.post<any>('/api/auth.kubuddy.cn/v4/user-group', data);
}

/** 批量删除用户-用户组绑定。 */
export function unbindUserGroup(uids: string[]) {
  return requestClient.delete<any>('/api/auth.kubuddy.cn/v4/user-group', {
    params: { uid: uids },
  });
}

/** 用户组-角色绑定列表。 */
export function listGroupRoleBindings(params: {
  groupId?: string;
  pageNum?: number;
  pageSize?: number;
  roleId?: string;
}) {
  return requestClient.get<Page<any>>('/api/auth.kubuddy.cn/v4/group-role', {
    params,
  });
}

/** 新增用户组-角色绑定。 */
export function bindGroupRole(data: Record<string, any>) {
  return requestClient.post<any>('/api/auth.kubuddy.cn/v4/group-role', data);
}

/** 批量删除用户组-角色绑定。 */
export function unbindGroupRole(uids: string[]) {
  return requestClient.delete<any>('/api/auth.kubuddy.cn/v4/group-role', {
    params: { uid: uids },
  });
}

/* ------------------------------------------------------------------ *
 * 详情页数据源
 * ------------------------------------------------------------------ */

/** 用户详情。 */
export function getUser(uid: string, source = 'dao') {
  return requestClient.get<KubuddyUser>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}`,
    { params: { source } },
  );
}

/** 用户组详情。 */
export function getUserGroup(uid: string) {
  return requestClient.get<KubuddyUserGroup>(
    `/api/auth.kubuddy.cn/v4/group/${encodeURIComponent(uid)}`,
  );
}

/** 角色详情。 */
export function getRole(uid: string) {
  return requestClient.get<KubuddyRole>(
    `/api/auth.kubuddy.cn/v4/role/${encodeURIComponent(uid)}`,
  );
}

/** 用户「拥有权限」（继承自用户组与角色）。 */
export function getUserAccessRules(uid: string) {
  return requestClient.get<AccessRule[]>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}/review-access-rule`,
  );
}

/** 用户组「拥有权限」。 */
export function getGroupAccessRules(uid: string) {
  return requestClient.get<AccessRule[]>(
    `/api/auth.kubuddy.cn/v4/group/${encodeURIComponent(uid)}/review-access-rule`,
  );
}

/** 授权目录（业务视图树；type = kuboard / cluster / namespace）。 */
export function getAuthorityCatalog(type: 'cluster' | 'kuboard' | 'namespace') {
  return requestClient.get<AuthorityNode[]>(
    '/api/auth.kubuddy.cn/v4/authority-option/catalog',
    { params: { type } },
  );
}
