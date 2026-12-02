import { encodePassword } from '#/api/core/auth';
import { requestClient } from '#/api/request';

/**
 * 「账号」侧的登录域自助接口（个人中心 / 管理员重置 MFA / 令牌续期）。
 *
 * 后端真相源：
 *   - `biz/service/login_extra.go:341` updateUserPassword
 *   - `biz/service/login_extra.go:609` muteBackupReminder
 *   - `biz/service/login_mfa.go:280+` mfaRegenerateRecoveryCodes
 *   - `biz/service/impl.go:72` loginRefreshToken
 */

/**
 * 修改**当前登录用户**的密码。
 *
 * ⚠️ 参数形态是 **query 参数 `password`（Base64）**，不是 JSON body：
 * 后端是 `@RequestParam("password")`（`LoginController.java:updateUserPassword`），
 * 复刻端 `model/login/login.go` 的绑定标签是 `query:"password"`，且 handler
 * 用 `QueryParamMissing` 判必填（`biz/handler/login/login_controller.go:144-149`）
 * ⇒ 发 JSON body 会得到 400「Required parameter 'password' is not present.」。
 *
 * ⚠️ 复刻端此前的实现发的是 JSON `{currentPassword, newPassword}`
 * （两个字段后端一个都不认）⇒ 「修改密码」一直是坏的。本函数是正确的形态。
 */
export function updateUserPasswordApi(newPassword: string) {
  return requestClient.post<string>(
    '/api/login.kubuddy.cn/v4/login-update-password',
    undefined,
    { params: { password: encodePassword(newPassword) } },
  );
}

/**
 * 重新生成 MFA 恢复码。
 *
 * body `{authCode}`（@NotEmpty）：可以是 6 位 TOTP，也可以是**现有**的 16 位恢复码
 * （后端 `mfaRegenerateRecoveryCodes` 先试 TOTP，再试恢复码）。
 * 成功后返回**新生成的 10 个恢复码**（旧的作废）。
 */
export function regenerateRecoveryCodesApi(authCode: string) {
  return requestClient.post<{ recoveryCodes: string[]; remaining: number }>(
    '/api/login.kubuddy.cn/v4/login-mfa/recovery-codes/regenerate',
    { authCode },
  );
}

/** 静音「配置备份」提醒；返回静音截止时间。 */
export function muteBackupReminderApi() {
  return requestClient.post<string>(
    '/api/login.kubuddy.cn/v4/login-backup-reminder/mute',
  );
}

/** 续期响应（信封的 `data` 段）。 */
export interface RefreshTokenResult {
  accessToken?: string;
}

/**
 * 用当前令牌换一个新令牌（透明续期）。
 *
 * 上游在 axios 请求拦截器里对**几乎每个请求**做一次（1 分钟节流），见
 * 原版 bundle `index-8E-ewyVQ.js` off≈1599791 的 `K$`。
 * 复刻端把这段逻辑放在 `api/request.ts` 的请求拦截器里（`maybeRefreshToken`），
 * 本函数只提供一次性调用面。
 *
 * ⚠️ `responseReturn: 'body'`：续期后要拿**信封的 `timestamp`** 作为
 * 下次节流的基准（上游 `setTokenRefreshTime(Rt(o.timestamp))`），
 * 只解 `data` 会丢掉它。
 */
export async function refreshAccessTokenApi() {
  const envelope = await requestClient.post<{
    code?: number;
    data?: RefreshTokenResult;
    timestamp?: string;
  }>('/api/login.kubuddy.cn/v4/login-refresh-token', undefined, {
    responseReturn: 'body',
  });
  return {
    accessToken: envelope?.data?.accessToken,
    timestamp: envelope?.timestamp,
  };
}
