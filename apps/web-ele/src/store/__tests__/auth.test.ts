import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '../auth';

/**
 * 认证 store 回归：
 *  - #72 登录成功响应里的 mfaBindRequired 必须透传并优先跳 /profile/mfa；
 *  - #79 登出回跳目标由 vue-router 编码一次（不能再 encodeURIComponent）。
 */
const routerMock = {
  currentRoute: {
    value: {
      fullPath: '/k8s/c1/apps/v1/namespaces/ns/deployments/foo?x=1',
      path: '/x',
    },
  },
  push: vi.fn(),
  replace: vi.fn(),
};
const accessState = {
  accessToken: null as null | string,
  setAccessToken: vi.fn((v: null | string) => {
    accessState.accessToken = v;
  }),
  setLoginExpired: vi.fn(),
  setTokenRefreshTime: vi.fn(),
};
const loginApiMock = vi.fn();
const logoutApiMock = vi.fn();
const getUserInfoApiMock = vi.fn();
const oidcLogoutMock = vi.fn();
const setUnauthorizedHandlerMock = vi.fn();

vi.mock('vue-router', () => ({
  useRouter: () => routerMock,
}));
vi.mock('@kubuddy/preferences', () => ({
  preferences: { app: { defaultHomePath: '/home/index' } },
}));
vi.mock('@kubuddy/stores', () => ({
  resetAllStores: vi.fn(),
  useAccessStore: () => accessState,
  useUserStore: () => ({ setUserInfo: vi.fn() }),
}));
vi.mock('#/api/core/auth', () => ({
  loginApi: (...args: any[]) => loginApiMock(...args),
  logoutApi: (...args: any[]) => logoutApiMock(...args),
}));
vi.mock('#/api/core/oidc', () => ({
  oidcLogout: (...args: any[]) => oidcLogoutMock(...args),
}));
vi.mock('#/api/core/user', () => ({
  getUserInfoApi: (...args: any[]) => getUserInfoApiMock(...args),
}));
vi.mock('#/api/request', () => ({
  setUnauthorizedHandler: (...args: any[]) =>
    setUnauthorizedHandlerMock(...args),
}));

const userInfo = {
  homePath: '/home/index',
  roles: ['admin'],
  userId: 'u1',
} as any;

beforeEach(() => {
  setActivePinia(createPinia());
  routerMock.push.mockReset();
  routerMock.replace.mockReset();
  loginApiMock.mockReset();
  logoutApiMock.mockReset();
  getUserInfoApiMock.mockReset();
  oidcLogoutMock.mockReset();
  accessState.accessToken = null;
  accessState.setAccessToken.mockClear();
  getUserInfoApiMock.mockResolvedValue(userInfo);
  logoutApiMock.mockResolvedValue({});
});

describe('authLogin · mfaBindRequired（#72）', () => {
  it('成功响应含 mfaBindRequired ⇒ 透传给 onSuccess 且标记为强制绑定', async () => {
    loginApiMock.mockResolvedValue({
      accessToken: 'tok',
      mfaBindRequired: true,
      timestamp: '2026-12-25T00:00:00Z',
    });
    const auth = useAuthStore();
    const onSuccess = vi.fn().mockResolvedValue(undefined);
    const result = await auth.authLogin(
      { password: 'p', username: 'u' },
      onSuccess,
    );
    expect(result.mfaBindRequired).toBe(true);
    expect(result.mfaRequired).toBe(false);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0]?.[0]).toEqual(userInfo);
    expect(onSuccess.mock.calls[0]?.[1]).toEqual({ mfaBindRequired: true });
  });

  it('普通登录 ⇒ mfaBindRequired=false', async () => {
    loginApiMock.mockResolvedValue({ accessToken: 'tok' });
    const auth = useAuthStore();
    const onSuccess = vi.fn().mockResolvedValue(undefined);
    const result = await auth.authLogin(
      { password: 'p', username: 'u' },
      onSuccess,
    );
    expect(result.mfaBindRequired).toBe(false);
    expect(onSuccess.mock.calls[0]?.[1]).toEqual({ mfaBindRequired: false });
  });

  it('未传 onSuccess 且强制绑定 ⇒ 默认跳 /profile/mfa（不回首页）', async () => {
    loginApiMock.mockResolvedValue({
      accessToken: 'tok',
      mfaBindRequired: true,
    });
    const auth = useAuthStore();
    await auth.authLogin({ password: 'p', username: 'u' });
    expect(routerMock.push).toHaveBeenCalledWith('/profile/mfa');
    expect(routerMock.push).not.toHaveBeenCalledWith('/home/index');
  });
});

describe('logout · 回跳目标编码（#79）', () => {
  it('query.to 传原始 fullPath（不手动 encodeURIComponent）', async () => {
    const auth = useAuthStore();
    await auth.logout();
    expect(routerMock.replace).toHaveBeenCalledWith({
      path: '/login',
      query: { to: '/k8s/c1/apps/v1/namespaces/ns/deployments/foo?x=1' },
    });
  });

  it('redirect=false ⇒ 不带 to', async () => {
    const auth = useAuthStore();
    await auth.logout(false);
    expect(routerMock.replace).toHaveBeenCalledWith({
      path: '/login',
      query: {},
    });
  });
});
