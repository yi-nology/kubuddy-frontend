/**
 * KuBuddy 站点地址（前端侧单一真相源）。
 *
 * 默认值来自 @kubuddy/constants（与后端/官网同源），
 * 构建期可用 VITE_APP_SITE_URL / VITE_APP_SITE_BASE 覆盖（换域名只动构建参数）。
 */
import { KUBUDDY_SITE_BASE, KUBUDDY_SITE_URL } from '@kubuddy/constants';

/** 站点根地址（无尾斜杠） */
export const SITE_URL = (
  import.meta.env.VITE_APP_SITE_URL ?? KUBUDDY_SITE_URL
).replace(/\/$/, '');

/** 站点子路径（始终以 / 开头、/ 结尾） */
export const SITE_BASE = (
  import.meta.env.VITE_APP_SITE_BASE ?? KUBUDDY_SITE_BASE
)
  .replace(/^([^/])/, '/$1')
  .replace(/([^/])$/, '$1/');

/** 拼站点内路径：sitePath('changelog/') → 'https://.../kubuddy-site/changelog/' */
export const sitePath = (path: string): string =>
  `${SITE_URL}${SITE_BASE}${path.replace(/^\//, '')}`;
