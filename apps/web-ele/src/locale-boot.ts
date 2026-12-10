/**
 * 启动时的语言选择 —— 修一个真实缺陷：语言偏好刷新后丢失。
 *
 * 事实（2026-12-10 实测，两侧对照 + 本地复现）：
 *   在登录页「语言」下拉里选 English ⇒ `…-preferences-locale` 已写成 `en-US`；
 *   **刷新后**又变回 `zh-CN`（页面回到中文）。
 *
 * 根因在 `@kubuddy-core/preferences` 的 `initPreferences`：
 *   `merge({}, this.initialPreferences, cachedPreferences)`
 *   —— 注释写明「初始化配置优先，缓存仅补齐缺失字段」。
 * 而 `apps/web-ele/src/preferences.ts` **显式写了** `app.locale: 'zh-CN'`，
 * 于是缓存里选过的 `en-US` 永远被覆盖 ⇒ 不只是登录页，登录后侧栏那个
 * vben 语言开关同样「切了刷新就回退」。
 *
 * 修法不动机器里的合并语义（那是全仓所有偏好的既有口径），只在启动时把
 * **缓存的 locale 再应用一次**：缓存优先，其次 overrides 的默认值。
 */
export type BootLocale = 'en-US' | 'zh-CN';

/** 归一成受支持的语言（其余一律 null = 不干预）。 */
export function asBootLocale(v: unknown): BootLocale | null {
  return v === 'en-US' || v === 'zh-CN' ? v : null;
}

/**
 * 从缓存的原始字符串里读出语言。
 *
 * StorageManager 落盘形态是 `{"value": "en-US"}`；也兼容裸字符串（历史/手写数据）。
 */
export function readCachedLocale(
  raw: null | string | undefined,
): BootLocale | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'string') return asBootLocale(parsed);
    if (parsed && typeof parsed === 'object' && 'value' in parsed) {
      return asBootLocale((parsed as { value?: unknown }).value);
    }
    return null;
  } catch {
    return null;
  }
}

/** 启动时该用的语言：缓存优先，其次 overrides 的默认值，最后 zh-CN。 */
export function pickBootLocale(
  cached: BootLocale | null,
  fallback: string | undefined,
): BootLocale {
  return cached ?? asBootLocale(fallback) ?? 'zh-CN';
}

/** 偏好缓存里语言所在的 key（StorageManager 的 key 形态：`<namespace>-preferences-locale`）。 */
export function localeStorageKey(namespace: string): string {
  return `${namespace}-preferences-locale`;
}
