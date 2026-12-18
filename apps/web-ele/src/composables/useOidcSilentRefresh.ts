import { onBeforeUnmount, ref, watch } from 'vue';

import { useAccessStore } from '@kubuddy/stores';

import { getLoginConfig, oidcSilentRefresh } from '#/api/core/oidc';
import {
  OIDC_SILENT_REFRESH_INTERVAL_MS,
  OIDC_SILENT_REFRESH_SKEW_SECONDS,
  OIDC_SILENT_REFRESH_THRESHOLD_DEFAULT,
} from '#/constants/oidc';
import { isOidcToken, shouldRefreshToken } from '#/utils/oidc';

/**
 * OIDC 静默续期（逐字移植上游 bundle 的 `GLe` composable）。
 *
 * 上游真相源：原版 `index-BKoGh5c-.js` 里 `GLe()` + `WLe()`：
 *
 * ```js
 * const HLe = 6e4, cb = 300, ULe = 30;
 * function GLe(){
 *   const e = ya();                    // 令牌 store
 *   const t = Q(false), n = Q(false);  // refreshRequired / active
 *   let r, a = false, o = false, s = {enabled:true, thresholdSeconds:cb};
 *   function l(){                      // 当前令牌（且必须是 oidc 来的）
 *     const f = e.token; if(!f) return null;
 *     const p = $z(f); return !p || p.source !== "oidc" ? null : f;
 *   }
 *   async function i(){                // 续期一次
 *     if(a || t.value) return;
 *     const f = l();
 *     if(f && (o || (s = await WLe(), o = true),
 *               !(!s.enabled || !jLe(f, s.thresholdSeconds)))){
 *       a = true;
 *       try{
 *         const v = (await EAe.silentRefresh()).data?.data?.accessToken;
 *         typeof v === "string" && v.length > 0
 *           ? (e.setToken(v), e.setTokenRefreshTime(new Date))
 *           : t.value = true;           // 续不了 ⇒ 停止重试
 *       }catch{} finally { a = false }
 *     }
 *   }
 *   function c(){ n.value || (n.value = true, i(), r = setInterval(() => { i() }, HLe)); }
 *   function u(){ n.value = false; r !== void 0 && (clearInterval(r), r = void 0); }
 *   Ue(() => e.token, (f, p) => { f && f !== p && (t.value = false, o = false) });
 *   nn() && yn(u);                     // onBeforeUnmount(stop)
 *   return { refreshRequired: t, active: n, start: c, stop: u };
 * }
 * ```
 *
 * 与上游的差异（均已确认不影响行为）：
 *   - 令牌 store：上游 `ya()`（kuboard-user）⇒ 复刻端用 `useAccessStore()`；
 *   - 响应解包：上游取 `.data.data.accessToken`（裸 axios）⇒ 复刻端的
 *     requestClient 已拆信封，直接拿 `{accessToken}`；
 *   - 上游续期成功后调 `setTokenRefreshTime(new Date)` —— 已接上（2026-12-18）：
 *     写进 access store 的 `tokenRefreshTime`，供 `api/auth-refresh.ts` 的
 *     login-refresh-token 1 分钟节流使用（ISSUE-122 ⑨ 尾项）。
 */
export function useOidcSilentRefresh() {
  const accessStore = useAccessStore();

  /** 续期失败（后端没给新令牌）⇒ 停止重试，等用户重新登录。 */
  const refreshRequired = ref(false);
  /** 轮询是否已启动。 */
  const active = ref(false);

  let timer: ReturnType<typeof setInterval> | undefined;
  /** 正在续期（防重入）。 */
  let refreshing = false;
  /** 登录配置是否已拉过（上游 o 标志）。 */
  let configLoaded = false;
  let config = {
    enabled: true,
    thresholdSeconds: OIDC_SILENT_REFRESH_THRESHOLD_DEFAULT,
  };

  /** 当前令牌（且必须是 OIDC 登录来的）。 */
  function currentOidcToken(): null | string {
    const token = accessStore.accessToken;
    if (!token) {
      return null;
    }
    return isOidcToken(token) ? token : null;
  }

  /** 拉登录配置（开关 + 阈值）；拉不到 ⇒ 用默认值（上游同款）。 */
  async function loadConfig() {
    try {
      const cfg = (await getLoginConfig()) ?? {};
      return {
        enabled: cfg.oidcSilentRefreshEnabled !== false,
        thresholdSeconds:
          typeof cfg.oidcSilentRefreshThresholdSeconds === 'number'
            ? cfg.oidcSilentRefreshThresholdSeconds
            : OIDC_SILENT_REFRESH_THRESHOLD_DEFAULT,
      };
    } catch {
      return {
        enabled: true,
        thresholdSeconds: OIDC_SILENT_REFRESH_THRESHOLD_DEFAULT,
      };
    }
  }

  /** 续期一次（上游 i()）。 */
  async function refreshOnce() {
    if (refreshing || refreshRequired.value) {
      return;
    }
    const token = currentOidcToken();
    if (!token) {
      return;
    }
    if (!configLoaded) {
      config = await loadConfig();
      configLoaded = true;
    }
    if (!config.enabled) {
      return;
    }
    if (
      !shouldRefreshToken(
        token,
        config.thresholdSeconds,
        OIDC_SILENT_REFRESH_SKEW_SECONDS,
      )
    ) {
      return;
    }
    refreshing = true;
    try {
      const result = await oidcSilentRefresh();
      const newToken = result?.accessToken;
      if (typeof newToken === 'string' && newToken.length > 0) {
        accessStore.setAccessToken(newToken);
        // 原版同款：续期成功后 setTokenRefreshTime(new Date)，
        // 给请求拦截器的 login-refresh-token 1 分钟节流做基准
        // （上游 `index-BKoGh5c-.js` GLe：`e.setToken(v), e.setTokenRefreshTime(new Date)`）。
        accessStore.setTokenRefreshTime(new Date().toISOString());
      } else {
        // 后端续不了（data 缺席）⇒ 标记 refreshRequired ⇒ 停止重试。
        refreshRequired.value = true;
      }
    } catch {
      // 上游 catch 是空实现：失败不置 refreshRequired，下一轮轮询会再试。
    } finally {
      refreshing = false;
    }
  }

  /** 启动轮询（上游 c()）。 */
  function start() {
    if (active.value) {
      return;
    }
    active.value = true;
    void refreshOnce();
    timer = setInterval(() => {
      void refreshOnce();
    }, OIDC_SILENT_REFRESH_INTERVAL_MS);
  }

  /** 停止轮询（上游 u()）。 */
  function stop() {
    active.value = false;
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  // 令牌换了 ⇒ 清掉 refreshRequired 与已加载的配置（上游同款）。
  watch(
    () => accessStore.accessToken,
    (now, old) => {
      if (now && now !== old) {
        refreshRequired.value = false;
        configLoaded = false;
      }
    },
  );

  onBeforeUnmount(stop);

  return { active, refreshRequired, start, stop };
}
