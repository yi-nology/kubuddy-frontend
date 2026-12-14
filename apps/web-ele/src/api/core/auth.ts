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
  /** 信封时间戳（续期节流的基准，见 store/auth.ts 的 setTokenRefreshTime）。 */
  timestamp?: string;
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

/**
 * 登录。
 *
 * ⚠️ 用 `responseReturn: 'body'` 拿**整份信封**：上游登录成功后立刻把信封的
 * `timestamp` 写成透明续期的时间戳基准
 * （原版 bundle `LoginForm-DT2HgWvP.js`：`x.setTokenRefreshTime(ge(p.timestamp))`）。
 * 只解 `data` 段会丢掉它 ⇒ 续期节流失效（每个请求都会续期一次）。
 * 这里把 `timestamp` 摊平进返回值，保持上游两处信息在同一次调用里。
 */
export async function loginApi(data: LoginParams) {
  const envelope = await requestClient.post<any>(
    '/api/login.kubuddy.cn/v4/login',
    {
      ...data,
      password: encodePassword(data.password),
      userSource: data.userSource ?? 'dao',
    },
    { responseReturn: 'body' },
  );
  return {
    ...envelope?.data,
    timestamp: envelope?.timestamp,
  } as LoginResult;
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
    /**
     * 账号可用性（原版由接口给，2026-12-08 起复刻后端同发）。
     * 取值：enabled / locked / expired / passwordExpired。
     */
    accessState?: string;
    /** 非健康态的原因数据（键随状态不同）。 */
    accessStateDetail?: {
      expiredAt?: string;
      failedAttempts?: number;
      lockUntil?: string;
      maxAttempts?: number;
      passwordExpiredAt?: string;
    };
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
  /** 创建时间上界（后端 `authDateLayout` 形态，见 views/auth/query.ts）。 */
  endTime?: string;
  name?: string;
  pageNum?: number;
  pageSize?: number;
  source?: string;
  /** 创建时间下界。 */
  startTime?: string;
  status?: string;
  uid?: string;
}) {
  return requestClient.get<Page<KubuddyUser>>('/api/auth.kubuddy.cn/v4/users', {
    params,
  });
}

/** 列出用户组（列表页走 /group，/user-group 是成员关联接口）。 */
export function listUserGroups(params: {
  /**
   * 排除已绑定到该角色的用户组（后端 `auth.go:2197` 的 excludeRole）。
   * 上游 `KbSelectGroup` 的 `exclude-role` 对应它。
   */
  /** 创建时间上界。 */
  endTime?: string;
  excludeRole?: string;
  name?: string;
  pageNum?: number;
  pageSize?: number;
  /** 创建时间下界。 */
  startTime?: string;
  /** 用户组状态（enabled / disabled）。 */
  status?: string;
}) {
  return requestClient.get<Page<KubuddyUserGroup>>(
    '/api/auth.kubuddy.cn/v4/group',
    { params },
  );
}

/** 列出角色。 */
export function listRoles(params: {
  /**
   * 排除已绑定到该用户组的角色（后端 `auth.go:2490` 的 excludeGroup）。
   * 上游 `KbSelectRole` 的 `exclude-group` 对应它。
   */
  /** 创建时间上界。 */
  endTime?: string;
  excludeGroup?: string;
  name?: string;
  pageNum?: number;
  pageSize?: number;
  /** 按作用域类型过滤（后端 `auth.go:2487`；上游 `KbSelectRole` 的 `scope-type`）。 */
  scopeType?: string;
  /** 创建时间下界。 */
  startTime?: string;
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

/**
 * 回置用户的 MFA 绑定（管理员操作）。
 *
 * ⚠️ **body 必填**：后端 `resetMfa` 走 `@Valid AdminResetMfaRequest`
 * （`auth.go:1933+`）⇒ `reason` @NotEmpty、`issueRecoveryCodes` @NotNull，
 * 任一缺失即 400（空体时文案是「重置原因不能为空」）。
 * 复刻端此前无 body 调用 ⇒ 该按钮一直是坏的。
 *
 * 返回 `{emergencyCodes?: string[], emergencyCodesCount: number}`：
 * `issueRecoveryCodes=false` 时 `emergencyCodes` 键**整体省略**（后端 NON_NULL 语义）。
 */
export function resetUserMfa(
  uid: string,
  data: { issueRecoveryCodes: boolean; reason: string },
) {
  return requestClient.post<any>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}/reset-mfa`,
    data,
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

/**
 * 用户-用户组绑定列表。
 *
 * ⚠️ 参数名必须是 `groupUid` / `userUid`：后端只读这两个键
 * （`biz/service/auth.go:2980/2983`），发 `groupId` / `userId` 不会报错、
 * 条件是**静默被忽略** ⇒ 列表返回全部绑定（实测踩过：用户详情页把 admin 的绑定
 * 显示到了新用户名下）。上游 SDK 同名（`index-8E-ewyVQ.js` 的 listUserGroup）。
 */
export function listUserGroupBindings(params: {
  groupUid?: string;
  pageNum?: number;
  pageSize?: number;
  userUid?: string;
}) {
  return requestClient.get<Page<any>>('/api/auth.kubuddy.cn/v4/user-group', {
    params,
  });
}

/**
 * 新增用户-用户组绑定。
 *
 * ⚠️ body 是**顶层 JSON 数组**，元素字段 `{userSource, userId, groupId, expiryDate}`
 * 且四者都 @NotNull：
 *   - 后端签名 `createUserGroup(@Valid @RequestBody List<KuboardUserGroupCreate>)`
 *     （`biz/service/auth.go:3029`），元素模型见 `model/auth/auth.go:1101`；
 *   - 上游同形：`GroupUserAddGroup-*.js` 里
 *     `o.push({userId, userSource, groupId, expiryDate})` 再
 *     `createUserGroup({kuboardUserGroupCreate: o})`。
 * 注意这里的键**就是** `userId` / `groupId`，与列表接口的查询参数
 * `userUid` / `groupUid` 不同名（两套 DTO，别互相抄）。
 * 发成单个对象 ⇒ 400「Failed to read request」（实测踩过）。
 * `expiryDate` 用 `formatJacksonDate` 的格式（后端 `authDateLayout`）。
 */
export function bindUserGroup(
  items: Array<{
    expiryDate: string;
    groupId: string;
    userId: string;
    userSource: string;
  }>,
) {
  return requestClient.post<any>('/api/auth.kubuddy.cn/v4/user-group', items);
}

/** 批量删除用户-用户组绑定。 */
/**
 * 修改用户-用户组绑定（PUT /user-group/{uid}）。
 *
 * ⚠️ 别用 `updateUserGroup` —— 那个函数 PUT 的是 **`/v4/group/{uid}`（用户组本身）**，
 * 不是绑定行。两者名字撞了：`updateUserGroup` 属于用户组 CRUD，本函数才属于绑定表。
 * 实测踩过：绑定「编辑」保存时 400「Failed to read request」（绑定体被发给了用户组端点）。
 * body 是**扁平的 KuboardUserGroup 绑定对象**，12 个 @NotNull 字段全要回写
 * （`biz/service/auth.go:881` 的 authCheckUserGroupBody），并带 `resourceVersion` 乐观锁。
 */
export function updateUserGroupBinding(uid: string, data: Record<string, any>) {
  return requestClient.put<any>(
    `/api/auth.kubuddy.cn/v4/user-group/${encodeURIComponent(uid)}`,
    data,
  );
}

export function unbindUserGroup(uids: string[]) {
  return requestClient.delete<any>('/api/auth.kubuddy.cn/v4/user-group', {
    params: { uid: uids },
  });
}

/**
 * 用户组-角色绑定列表。
 *
 * ⚠️ 参数名必须是 `groupUid` / `roleUid`（`biz/service/auth.go:3342/3345`），
 * 错写 `groupId` / `roleId` 会被静默忽略、返回全部绑定。
 */
export function listGroupRoleBindings(params: {
  groupUid?: string;
  pageNum?: number;
  pageSize?: number;
  roleUid?: string;
}) {
  return requestClient.get<Page<any>>('/api/auth.kubuddy.cn/v4/group-role', {
    params,
  });
}

/**
 * 新增用户组-角色绑定。
 *
 * body 必须是**顶层数组**，元素
 * `{groupId, roleId, scopeCluster?, scopeNamespace?}`（`model/auth/auth.go:523`；
 * 上游 `GroupRoleAddRole-*.js` 按 `role.spec.scopeType` 决定是否带 scope 字段）。
 * 作用域的选择由 `BindRoleToGroupDialog` / `BindGroupToRoleDialog` 负责
 * （ISSUE-127 已收口：2026-12-14 第三十二轮 43 浏览器实测，body 确实是顶层数组
 * 且带 `scopeCluster`）；发单个对象 ⇒ 后端 400。
 */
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

/**
 * 用户「拥有权限」（继承自用户组与角色）。
 *
 * `userSource` 是后端 `reviewUserAccessRule` 的枚举参数（dao | webhook | oidc），
 * 缺省按 `dao`。上游传的是**该用户自己的** `spec.source`
 * （原版 `ReviewAccessRule-BzPsudMM.js`：`userSource: i.user.spec.source`）——
 * 因为 webhook/oidc 用户要另外解析外部分组
 * （后端 `authAppendWebhookGroupEntities`）。
 *
 * 返回**数组**（`reviewUserAccessRule` 直接 `response.OK(c, out)`）。
 */
export function getUserAccessRules(uid: string, userSource = 'dao') {
  return requestClient.get<AccessRule[]>(
    `/api/auth.kubuddy.cn/v4/users/${encodeURIComponent(uid)}/review-access-rule`,
    { params: { userSource } },
  );
}

/**
 * 用户组「拥有权限」。
 *
 * ⚠️ 返回值同样是**数组**，不是 `{rules:[...]}` 包裹：后端
 * `reviewGroupAccessRule` 与用户版走同一段 `out := make([]any, …)`
 * 后 `response.OK(c, out)`（`biz/service/auth_authority.go:158-164`）。
 */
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
