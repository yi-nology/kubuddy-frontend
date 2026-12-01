import type { UserInfo } from '@kubuddy/types';

import { requestClient } from '#/api/request';

/** KuBuddy 用户资料（对应 KubuddyUser）。 */
export interface KubuddyProfile {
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
    mfaEnabled?: boolean;
    passwordExpiryDate?: string;
    status?: string;
  };
}

/** 当前用户资料（原始信封数据）。 */
export async function getKubuddyProfileApi() {
  return requestClient.get<KubuddyProfile>(
    '/api/login.kubuddy.cn/v4/login-get-profile',
  );
}

/**
 * 当前用户信息（转成 vben 的 UserInfo 形态）。
 *
 * KuBuddy 的权限判定在后端（accessRules），前端不做角色过滤 ⇒ roles 恒为空数组。
 */
export async function getUserInfoApi(): Promise<UserInfo> {
  const profile = await getKubuddyProfileApi();
  return {
    avatar: '',
    desc: profile?.spec?.email ?? '',
    homePath: '/home/index',
    realName: profile?.spec?.fullName || profile?.metadata?.name || '',
    roles: [],
    token: '',
    userId: profile?.metadata?.uid ?? '',
    username: profile?.metadata?.name || '',
  };
}
