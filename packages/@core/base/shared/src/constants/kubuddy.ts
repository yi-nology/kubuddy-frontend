/**
 * KuBuddy 品牌常量（单一真相源）。
 *
 * 为什么放在 shared：官网地址、仓库地址、Logo 资源会被「关于页」「登录页」
 * 「偏好设置」多处引用，散落即漂移。
 *
 * 站点地址有两个来源，优先级见 apps/web-ele/src/constants/site.ts：
 *   1. 构建期环境变量 VITE_APP_SITE_URL（换域名走构建参数，不改代码）
 *   2. 本文件的默认值
 */

/**
 * @zh_CN KuBuddy 官网 / 文档地址
 */
export const KUBUDDY_SITE_URL = 'https://yi-nology.github.io/kubuddy-site';

/**
 * @zh_CN 官网部署子路径（GitHub Pages 项目页）
 */
export const KUBUDDY_SITE_BASE = '/kubuddy-site/';

/**
 * @zh_CN 前端仓库地址
 */
export const KUBUDDY_GITHUB_URL =
  'https://github.com/yi-nology/kubuddy-frontend';

/**
 * @zh_CN 服务端仓库地址
 */
export const KUBUDDY_SERVICE_GITHUB_URL =
  'https://github.com/yi-nology/kubuddy-service';

/**
 * @zh_CN 官网仓库地址
 */
export const KUBUDDY_SITE_GITHUB_URL =
  'https://github.com/yi-nology/kubuddy-site';

/**
 * @zh_CN KuBuddy Logo（本地资源，运行时不再依赖外部 CDN）
 */
export const KUBUDDY_LOGO_URL = '/logo.svg';

/**
 * @zh_CN 默认头像（本地资源）
 */
export const KUBUDDY_AVATAR_URL = '/avatar.svg';

/**
 * @zh_CN 官网首页
 */
export const KUBUDDY_PREVIEW_URL = KUBUDDY_SITE_URL;

/**
 * @zh_CN 版本发布记录页
 */
export const KUBUDDY_CHANGELOG_URL = `${KUBUDDY_SITE_URL}${KUBUDDY_SITE_BASE}changelog/`;

/**
 * @zh_CN 文档入口
 */
export const KUBUDDY_DOC_URL = `${KUBUDDY_SITE_URL}${KUBUDDY_SITE_BASE}guide/`;
