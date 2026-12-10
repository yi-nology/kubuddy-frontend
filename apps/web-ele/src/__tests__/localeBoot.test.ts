import { describe, expect, it } from 'vitest';

import {
  asBootLocale,
  localeStorageKey,
  pickBootLocale,
  readCachedLocale,
} from '../locale-boot';

/**
 * 语言偏好的启动恢复 —— 修「切了 English、刷新回中文」。
 *
 * 根因：`initPreferences` = `merge({}, initialPreferences, cachedPreferences)`
 * （初始化配置优先），而 `preferences.ts` 显式写了 `app.locale:'zh-CN'` ⇒ 缓存被覆盖。
 * 这里把「缓存优先」的取值规则钉住。
 */
describe('boot locale', () => {
  it('从 StorageManager 的 {value} 形态读出语言', () => {
    expect(readCachedLocale('{"value":"en-US"}')).toBe('en-US');
    expect(readCachedLocale('{"value":"zh-CN"}')).toBe('zh-CN');
  });

  it('兼容裸字符串与脏数据', () => {
    expect(readCachedLocale('"en-US"')).toBe('en-US');
    expect(readCachedLocale('not-json')).toBeNull();
    expect(readCachedLocale(null)).toBeNull();
    expect(readCachedLocale('{"value":"fr-FR"}')).toBeNull();
  });

  it('缓存优先于默认值（这正是修复点）', () => {
    expect(pickBootLocale('en-US', 'zh-CN')).toBe('en-US');
    expect(pickBootLocale('zh-CN', 'zh-CN')).toBe('zh-CN');
  });

  it('没有缓存时用默认值，默认值非法则 zh-CN', () => {
    expect(pickBootLocale(null, 'en-US')).toBe('en-US');
    expect(pickBootLocale(null, 'zh-CN')).toBe('zh-CN');
    expect(pickBootLocale(null, undefined)).toBe('zh-CN');
  });

  it('存储 key 与实际落盘一致', () => {
    expect(localeStorageKey('kuboard-0.3.1-prod')).toBe(
      'kuboard-0.3.1-prod-preferences-locale',
    );
    expect(asBootLocale('zh-CN')).toBe('zh-CN');
  });
});
