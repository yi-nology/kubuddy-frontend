import { describe, expect, it } from 'vitest';

import {
  kuboardLanguageOf,
  LOGIN_LOCALE_OPTIONS,
  loginTexts,
  normalizeLoginLocale,
} from '../loginI18n';

/**
 * 登录页语言下拉（对齐活体原版 :30895 登录页的 button[aria-label="语言"]）：
 * 原版展开后是「简体中文 / English」两项；复刻此前没有这个下拉，且登录页文案写死中文，
 * 所以切了也没反应 —— 这里把「切换后文案真的变」钉成断言。
 */
describe('login 语言下拉', () => {
  it('两项与原版一致：简体中文 / English', () => {
    expect(LOGIN_LOCALE_OPTIONS.map((o) => o.label)).toEqual([
      '简体中文',
      'English',
    ]);
    expect(LOGIN_LOCALE_OPTIONS.map((o) => o.value)).toEqual([
      'zh-CN',
      'en-US',
    ]);
  });

  it('中文文案与原版逐字一致', () => {
    const zh = loginTexts('zh-CN');
    expect(zh.usernamePlaceholder).toBe('用户名：');
    expect(zh.passwordPlaceholder).toBe('请输入密码');
    expect(zh.reset).toBe('重置');
    expect(zh.login).toBe('登录');
  });

  it('切成 English 后文案真的变（不是只改了个变量）', () => {
    const en = loginTexts('en-US');
    expect(en.usernamePlaceholder).toBe('Username:');
    expect(en.passwordPlaceholder).toBe('Password');
    expect(en.reset).toBe('Reset');
    expect(en.login).toBe('Login');
    expect(en.login).not.toBe(loginTexts('zh-CN').login);
  });

  it('未知语言按中文处理（与原版默认 zh 一致）', () => {
    expect(normalizeLoginLocale(undefined)).toBe('zh-CN');
    expect(normalizeLoginLocale('fr-FR')).toBe('zh-CN');
    expect(loginTexts('fr-FR').login).toBe('登录');
  });

  it('kuboard-global.language 的兼容取值是 zh / en', () => {
    expect(kuboardLanguageOf('zh-CN')).toBe('zh');
    expect(kuboardLanguageOf('en-US')).toBe('en');
  });
});
