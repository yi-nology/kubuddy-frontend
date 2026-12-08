import { requestClient } from '#/api/request';

/**
 * 系统配置（system-config）读写。
 *
 * 上游真相源：
 *   - cn/kuboard/systemconfig/SystemConfigController.java（GET 列表 / GET by uid / PUT by uid）；
 *   - cn/kuboard/systemconfig/SystemConfigService.java#updateSystemConfigById
 *     （旧值留档 is_current=false，新值覆盖当前行；ConfigLogin 的
 *      oidcClientSecret 落盘前加密，且**对已带 ENC: 前缀的值幂等**）。
 *
 * ⚠️ PUT 是**整体替换 spec.data**（不是字段级 merge）⇒ 前端必须
 * 「读出完整对象 → 改要改的字段 → 整份写回」，否则被漏掉的字段会回落默认值。
 *
 * ⚠️ 域名段用 kubuddy.cn：与仓内其它模块的主口径一致（后端把
 * *.kubuddy.cn 注册成 *.kuboard.cn 的别名，两套等价）。
 */

/** 配置项的 metadata。 */
export interface SystemConfigMetadata {
  createTime?: string;
  name?: string;
  uid?: string;
  updateTime?: string;
}

/** 配置项本体（spec.data 是各配置自己的结构）。 */
export interface SystemConfig<T = Record<string, any>> {
  metadata: SystemConfigMetadata;
  spec: {
    data?: T;
    inject?: boolean;
    targetService?: string;
    targetType?: string;
  };
}

/**
 * 列表项（GET /api/config.kuboard.cn/v4/system-config）。
 *
 * 与 `SystemConfig` 的区别是**没有 `spec.data`**：后端 listSystemConfigs 的
 * select 只取 `id, name, is_current, is_inject, target_type, target_service,
 * create_time, update_time`，**不含 value 列**（对齐原版 mapper 的
 * selectConfigList）⇒ 要字段值必须按 uid 单读 `getSystemConfig`。
 */
export interface SystemConfigListItem {
  apiVersion?: string;
  kind?: string;
  metadata: SystemConfigMetadata;
  spec: {
    inject?: boolean;
    targetService?: string;
    targetType?: string;
  };
  status?: {
    /** `active`（is_current=true）/ `history`。 */
    status?: string;
  };
}

/** ConfigLogin 里与 OIDC 相关的字段（其余字段原样带回，不在这里声明）。 */
export interface OidcLoginFields {
  /** 是否启用 OIDC 单点登录。 */
  enableOidc?: boolean;
  /** 登录页「用户来源」里显示的提供方名字。 */
  oidcDisplayName?: string;
  /** IdP 的 issuer（服务端从容器内可达的那个）。 */
  oidcIssuerUri?: string;
  /** 浏览器侧可达的 issuer（与上面不同时填）。 */
  oidcIssuerExternalUri?: string;
  /** IdP 分配的 client_id。 */
  oidcClientId?: string;
  /** IdP 分配的 client_secret（落库加密，读出来是密文）。 */
  oidcClientSecret?: string;
  /** 请求的 scope（空格分隔）。 */
  oidcScopes?: string;
  /** 用户名取自哪个 claim。 */
  oidcUsernameClaim?: string;
  /** email 取自哪个 claim。 */
  oidcEmailClaim?: string;
  /** 显示名取自哪个 claim。 */
  oidcFullNameClaim?: string;
  /** 是否信任 IdP 的 email 声明。 */
  oidcTrustEmail?: boolean;
  /** 是否信任 IdP 已完成 MFA。 */
  oidcTrustIdpMfa?: boolean;
  /** 是否要求 IdP 完成 MFA（acr_values）。 */
  oidcRequireMfa?: boolean;
  /** 要求 MFA 时携带的 acr_values。 */
  oidcAcrValuesForMfa?: string;
  /** 允许发起 OIDC 登录的前端 origin 白名单。 */
  oidcAllowedOrigins?: string[];
  /** 是否启用静默续期。 */
  oidcSilentRefreshEnabled?: boolean;
  /** 静默续期阈值（秒）。 */
  oidcSilentRefreshThresholdSeconds?: number;
  /** 是否启用 backchannel logout。 */
  oidcBackchannelLogoutEnabled?: boolean;
}

/**
 * 读全部**当前生效**的配置项（GET /api/config.kuboard.cn/v4/system-config）。
 *
 * 后端 listSystemConfigs：只取 `is_current = true` 的行、按 `id asc` 排序。
 * 系统设置页靠它决定渲染哪些页签、页签顺序与文案（原先只有单读接口，
 * 页面只能用硬编码分区表——那正是版式漂移的根源）。
 */
export function listSystemConfigs() {
  return requestClient.get<SystemConfigListItem[]>(
    '/api/config.kuboard.cn/v4/system-config',
  );
}

/** 读单个配置项（GET /api/config.kuboard.cn/v4/system-config/{uid}）。 */
export function getSystemConfig<T = Record<string, any>>(uid: string) {
  return requestClient.get<SystemConfig<T>>(
    `/api/config.kuboard.cn/v4/system-config/${uid}`,
  );
}

/**
 * 整体替换一个配置项（PUT /api/config.kuboard.cn/v4/system-config/{uid}）。
 *
 * 请求体必须带 `metadata.uid`，且与路径 uid 一致（后端会校验，不一致 400）。
 */
export function updateSystemConfig<T = Record<string, any>>(
  uid: string,
  body: SystemConfig<T>,
) {
  return requestClient.put<SystemConfig<T>>(
    `/api/config.kuboard.cn/v4/system-config/${uid}`,
    body,
  );
}

/** ConfigLogin 的固定 uid（DDL 种子）。 */
export const CONFIG_LOGIN_UID = '00000000500';

/** ConfigAudit 的固定 uid（DDL 种子，审计策略页读写它）。 */
export const CONFIG_AUDIT_UID = '00000000600';

/** ConfigAuthToken 的固定 uid（DDL 种子，系统设置页 JWT 分区读写它）。 */
export const CONFIG_AUTH_TOKEN_UID = '00000000100';
