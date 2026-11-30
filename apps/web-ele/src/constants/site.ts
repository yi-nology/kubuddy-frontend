/**
 * KuBuddy 站点地址（前端侧单一真相源）。
 *
 * 默认值来自 @kubuddy/constants（与后端/官网同源），
 * 构建期可用 VITE_APP_SITE_URL / VITE_APP_SITE_BASE 覆盖（换域名只动构建参数）。
 */
import { KUBUDDY_SITE_BASE, KUBUDDY_SITE_ORIGIN } from '@kubuddy/constants';

/**
 * 站点源（host 根，无尾斜杠）。
 *
 * ⚠️ 与 SITE_URL 分开：SITE_URL 是**首页全址**（默认已含子路径 /kubuddy/），
 * 而拼站内路径需要的是「源 + 子路径」。若拿首页全址再拼一次子路径，
 * 会得到 /kubuddy/kubuddy/ ⇒ 404（实测过）。
 */
const SITE_ORIGIN = (
  import.meta.env.VITE_APP_SITE_ORIGIN ?? KUBUDDY_SITE_ORIGIN
).replace(/\/$/, '');

/** 站点子路径（始终以 / 开头、以 / 结尾） */
export const SITE_BASE = (
  import.meta.env.VITE_APP_SITE_BASE ?? KUBUDDY_SITE_BASE
)
  .replace(/^([^/])/, '/$1')
  .replace(/([^/])$/, '$1/');

/** 站点根地址（无尾斜杠） */
export const SITE_URL = (
  import.meta.env.VITE_APP_SITE_URL ?? `${SITE_ORIGIN}${SITE_BASE}`
).replace(/\/$/, '');

/**
 * 拼站点内路径：sitePath('changelog/') → 'https://yi-nology.github.io/kubuddy/changelog/'
 *
 * ⚠️ SITE_URL 默认**已经含**子路径 ⇒ 不能无条件再拼一次（那是 /kubuddy/kubuddy/）。
 * 故按「SITE_URL 是否已以子路径结尾」判：已含则直接用，否则补上。
 */
export const sitePath = (path: string): string => {
  const rel = path.replace(/^\//, '');
  const baseKey = SITE_BASE.replace(/\/$/, '');
  const prefix =
    baseKey && SITE_URL.endsWith(baseKey)
      ? SITE_URL
      : `${SITE_URL}${SITE_BASE}`;
  return `${prefix.replace(/\/$/, '')}/${rel}`;
};
