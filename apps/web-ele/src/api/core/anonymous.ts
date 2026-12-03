import { requestClient } from '#/api/request';

/**
 * 匿名域接口（对齐上游 Kuboard v4.3.7.1 anonymous 模块）。
 *
 * 真相源：
 *   - cn/kuboard/anonymous/AnonymousController.java:42-50（GET /branding，返回整个
 *     ConfigBranding 对象，未配置时 **data 为 null**）；
 *   - cn/kuboard/systemconfig/config/ConfigBranding.java:10-34（字段与声明序）；
 *   - 原版 SPA 消费方：index-8E-ewyVQ.js @2021932（App setup 拉取并落地）、
 *     index-B2288723.js @53997/@25637（侧栏 logo+标题、页脚）、
 *     index-DN8SFgvP.js @9774（登录页 logo/h1/productName/foot）、
 *     LoginForm-DT2HgWvP.js @2557（登录成功 toast 的 productName 变量）。
 *
 * ⚠️ 域名段同样是 **kuboard.cn**（原版实例只注册这段，见 api/core/oidc.ts 的说明）。
 */

/**
 * 终端主题（上游 ConfigBranding.terminalTheme）。
 *
 * 上游被 K8s 终端组件消费（index-8E-ewyVQ.js @1381132 的
 * getTerminalConfigFromGlobal）⇒ 属于终端域，本轮不移植，仅在这里保留类型
 * 以便响应体与原版同形。
 */
export interface BrandingTerminalTheme {
  fontColor?: string;
  fontSize?: number;
  lineHeight?: number;
  terminalTailLines?: number;
  themeName?: string;
  themeType?: string;
}

/**
 * 品牌配置（对应上游 ConfigBranding）。
 *
 * 字段顺序对齐后端 pkg/sysconf/config_login.go 的 ConfigBranding（= Java 声明序）。
 *
 * paletteId：原版 SPA **零使用**（bundle 里只有接口定义与响应体带它），
 * 这里声明但不消费，避免假装有渲染效果。
 */
export interface BrandingConfig {
  /** 页面标题（侧栏 logo 文本 + h1 + document.title）。 */
  title?: string;
  /** 调色板 id（上游零使用）。 */
  paletteId?: string;
  /** 产品名称（登录页副标题 / 欢迎语变量）。 */
  productName?: string;
  /** 页脚信息（原样渲染；等于字面量 kuboard.cn 时上游渲染成外链）。 */
  foot?: string;
  /** 站点图标（原版是 data URI；侧栏与登录页的 logo 也用它）。 */
  favicon?: string;
  /** 全局终端主题（终端域，本轮不移植）。 */
  terminalTheme?: BrandingTerminalTheme;
  /** 是否启用 Google Analytics。 */
  gaEnabled?: boolean;
}

/**
 * 品牌配置（GET /api/anonymous.kuboard.cn/v4/branding，匿名可读）。
 *
 * 上游未配置 SystemConfig 时 data 为 **null**（AnonymousController.java:44-49）；
 * 复刻端后端在未配置时返回默认值（pkg/sysconf/config_login.go:DefaultBranding）
 * ⇒ 这里仍按可空声明，容忍两种形态。
 */
export function getBranding() {
  return requestClient.get<BrandingConfig | null>(
    '/api/anonymous.kuboard.cn/v4/branding',
  );
}
