/**
 * 鉴权请求拦截器：透明续期 → Bearer 令牌 → 语言。
 *
 * 抽成工厂是为了让「裸客户端」（baseRequestClient / 续期客户端之外的实例）
 * 也能复用同一套头部，避免出现「某个客户端忘了带 Authorization」的陷阱。
 */
import { preferences } from '@kubuddy/preferences';
import { useAccessStore } from '@kubuddy/stores';

import { maybeRefreshToken } from '../auth-refresh';

export interface AuthInterceptorOptions {
  /** 是否执行透明续期（裸下载客户端一般也要，保持一致的行为）。 */
  refresh?: boolean;
}

export function createAuthRequestInterceptor(
  options: AuthInterceptorOptions = {},
) {
  const { refresh = true } = options;
  return {
    fulfilled: async (config: any) => {
      if (refresh) {
        await maybeRefreshToken(config);
      }
      const token = useAccessStore().accessToken;
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      config.headers['Accept-Language'] = preferences.app.locale;
      return config;
    },
  };
}
