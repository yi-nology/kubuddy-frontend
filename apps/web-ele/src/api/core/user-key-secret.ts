import { requestClient } from '#/api/request';
import { formatJacksonDate } from '#/utils/date-format';

/**
 * 访问密钥（KuboardUserKeySecret）的自助管理接口。
 *
 * 后端真相源：`biz/service/user_key_secret.go`（6 条路由，
 * 见 `router/login/login.go:37-70`）。
 *
 * ⚠️ 三条必须记住的语义（都是实测出来的，别按直觉改）：
 *
 * 1. **只能管理自己的密钥**：list 恒定按 `kb_user_id = 当前登录用户` 过滤；
 *    GET/PUT/DELETE 对他人记录返 403；create 的 `spec.userId` 必须是当前用户。
 *    ⇒ 这套接口是**个人中心的自助功能**，不是管理员页面（上游也确实挂在
 *    `/profile` 的「访问密钥」tab，见原版 bundle `index-uitWvxpb.js`）。
 *
 * 2. **`spec.secret` 是 Base64**：后端 `base64Std(e.Secret)` 编过
 *    （`user_key_secret.go` 的 `uksecOut`），前端必须解码才是可用的密钥。
 *    上游用 js-base64 的 `decode`；这里是 32 位纯字母 ⇒ `atob` 逐字节等价。
 *
 * 3. **`expiryDate` 的日期格式必须是 `yyyy-MM-dd'T'HH:mm:ss.SSSXXX`**
 *    （后端 `uksecDateRe`）；格式不对 ⇒ 400 `Failed to read request`。
 *    `toISOString()` 产出的是 `...Z`，虽然正则接受 `Z`，但上游发的是**本地时区
 *    偏移**形态，这里按上游产出偏移形态，避免差分台按字面判差。
 */

/** 状态枚举（后端 `uksecStatusValues`：expired | active | disabled）。 */
export type KeySecretStatus = 'active' | 'disabled' | 'expired';

/** 访问密钥（对应 KuboardUserKeySecret）。 */
export interface KubuddyUserKeySecret {
  apiVersion?: string;
  kind?: string;
  metadata?: {
    createTime?: string;
    name?: string;
    resourceVersion?: number;
    uid?: string;
    updateTime?: string;
  };
  spec?: {
    description?: string;
    expiryDate?: string;
    /** 业务 id（PUT 的 body 靠它定位行；与 metadata.uid 同值）。 */
    key?: string;
    /** Base64 编码的密钥本体（32 位字母）。 */
    secret?: string;
    userId?: string;
  };
  status?: { status?: KeySecretStatus };
}

/** 状态文案（上游 `KuboardUserKeySecretStatusStatusEnumWrapper`）。 */
export const KEY_SECRET_STATUS_TEXT: Record<KeySecretStatus, string> = {
  active: '有效',
  disabled: '已禁用',
  expired: '已过期',
};

/** 状态标签色（对齐上游 tagTypeDict）。 */
export const KEY_SECRET_STATUS_TAG: Record<
  KeySecretStatus,
  'danger' | 'info' | 'success'
> = {
  active: 'success',
  disabled: 'info',
  expired: 'danger',
};

/**
 * 把 Date 渲染成后端认的 `yyyy-MM-dd'T'HH:mm:ss.SSSXXX`（本地时区偏移形态）。
 *
 * 例：`2026-03-01T09:30:00.000+08:00` —— 实现见 `#/utils/date-format`
 * （与 `auth.go:176` 的 `authDateLayout` 同一口径）。
 */
export function formatKeySecretDate(date: Date): string {
  return formatJacksonDate(date);
}

/** 解码 `spec.secret`（Base64 ⇒ 明文密钥）。 */
export function decodeKeySecret(secret?: string): string {
  if (!secret) {
    return '';
  }
  try {
    return atob(secret);
  } catch {
    // 非标准 Base64（理论上不会出现）⇒ 原样返回，至少不静默清空
    return secret;
  }
}

/** 列出**当前登录用户**的访问密钥。 */
export function listUserKeySecrets(params: {
  description?: string;
  pageNum?: number;
  pageSize?: number;
  status?: KeySecretStatus;
  uid?: string;
}) {
  return requestClient.get<{
    list: KubuddyUserKeySecret[];
    pageNum: number;
    pageSize: number;
    total: number;
  }>('/api/login.kubuddy.cn/v4/user-key-secret', { params });
}

/**
 * 新建访问密钥。
 *
 * body 形态照上游 `KeyCreate-DfympodW.js` 逐字：
 * `{apiVersion, kind, metadata:{name:''}, spec:{description, userId, key:'', expiryDate}, status:{status:'active'}}`
 * （`key` 传空串由后端生成；`kind` 后端不校验，保持上游取值）。
 *
 * 后端返回**新建记录的 uid**（`response.OK(c, entity.ID)`）。
 */
export function createUserKeySecret(data: KubuddyUserKeySecret) {
  return requestClient.post<string>(
    '/api/login.kubuddy.cn/v4/user-key-secret',
    data,
  );
}

/** 取单条（含 Base64 的 `spec.secret`）。 */
export function getUserKeySecret(uid: string) {
  return requestClient.get<KubuddyUserKeySecret>(
    `/api/login.kubuddy.cn/v4/user-key-secret/${encodeURIComponent(uid)}`,
  );
}

/**
 * 修改访问密钥（说明 / 截止时间）。
 *
 * ⚠️ 路径 uid 必须等于 `body.metadata.uid`（否则 400 文案
 * 「请求路径中的 uid 与请求报文体中的 .metadata.uid 字段不匹配」），
 * 且后端用 `body.metadata.resourceVersion` 做乐观锁 —— 必须回传读到的版本号，
 * 否则 500「数据已被其他操作修改」。
 */
export function updateUserKeySecret(uid: string, data: KubuddyUserKeySecret) {
  return requestClient.put<string>(
    `/api/login.kubuddy.cn/v4/user-key-secret/${encodeURIComponent(uid)}`,
    data,
  );
}

/** 启用 / 禁用（body 只有 `{status}`）。 */
export function updateUserKeySecretStatus(
  uid: string,
  status: KeySecretStatus,
) {
  return requestClient.put<string>(
    `/api/login.kubuddy.cn/v4/user-key-secret/${encodeURIComponent(uid)}/status`,
    { status },
  );
}

/** 批量删除（`?uid=a&uid=b` 重复参数；返回删除行数）。 */
export function deleteUserKeySecrets(uids: string[]) {
  return requestClient.delete<number>(
    '/api/login.kubuddy.cn/v4/user-key-secret',
    { params: { uid: uids } },
  );
}
