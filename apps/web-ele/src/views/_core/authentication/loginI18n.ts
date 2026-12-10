/**
 * 登录页的双语文案 —— 对齐原版登录页的「语言」下拉（简体中文 / English）。
 *
 * 取证（2026-12-10，活体原版 :30895 登录页）：
 *   · 工具栏有一个 `button.header-icon-btn[aria-label="语言"]` 的 el-dropdown；
 *   · 展开后两项：**简体中文 / English**；
 *   · 同一行的「系统」是主题切换（system/light/dark），不是语言。
 * 复刻登录页此前**没有**这个下拉（也不吃 i18n，文案全是写死中文）⇒ 切了没反应。
 *
 * 为什么不把文案塞进全局语言包：登录页在 i18n setup 之前/之外渲染，且这些串只属于它；
 * 放本地字典能保证「切换即生效」，也不污染其它页面的 keys。
 */
export type LoginLocale = 'en-US' | 'zh-CN';

export interface LoginTexts {
  /** 「语言」按钮的无障碍标签（与原版 aria-label 同名）。 */
  languageAria: string;
  /** 登录按钮。 */
  login: string;
  /** MFA 验证码占位符。 */
  mfaPlaceholder: string;
  /** 密码占位符。 */
  passwordPlaceholder: string;
  /** 重置按钮。 */
  reset: string;
  /** 用户名占位符。 */
  usernamePlaceholder: string;
}

const ZH: LoginTexts = {
  languageAria: '语言',
  login: '登录',
  mfaPlaceholder: 'MFA 验证码',
  passwordPlaceholder: '请输入密码',
  reset: '重置',
  usernamePlaceholder: '用户名：',
};

const EN: LoginTexts = {
  languageAria: 'Language',
  login: 'Login',
  mfaPlaceholder: 'MFA code',
  passwordPlaceholder: 'Password',
  reset: 'Reset',
  usernamePlaceholder: 'Username:',
};

/** 语言下拉的两项（文案与原版一致，用各自语言书写）。 */
export const LOGIN_LOCALE_OPTIONS: Array<{
  label: string;
  value: LoginLocale;
}> = [
  { label: '简体中文', value: 'zh-CN' },
  { label: 'English', value: 'en-US' },
];

/** 取当前语言下的登录页文案（未知值一律按中文，与原版默认 zh 一致）。 */
export function loginTexts(locale: string | undefined): LoginTexts {
  return locale === 'en-US' ? EN : ZH;
}

/** 归一成受支持的语言（其余一律 zh-CN）。 */
export function normalizeLoginLocale(locale: string | undefined): LoginLocale {
  return locale === 'en-US' ? 'en-US' : 'zh-CN';
}

/**
 * 写 `kuboard-global.language` 的值（兼容口径）。
 *
 * 复刻多处（采集器、老逻辑）按这个 key 判断界面语言，取值是 `zh` / `en`；
 * 而 preferences 里存的是 `zh-CN` / `en-US` ⇒ 切换时两边一起写，别只写一边。
 */
export function kuboardLanguageOf(locale: LoginLocale): 'en' | 'zh' {
  return locale === 'en-US' ? 'en' : 'zh';
}
