/**
 * 系统设置字段规格表（按原版页签逐项取证）。
 *
 * 取证基准（原版前端产物，逐字）：
 *   · `ConfigLogin-CxBkDbBk.js`       → 用户登录设置（38 项 / 7 个分组）
 *   · `ConfigLogLevel-C7JA8bn9.js`    → 日志参数设置（5 项）
 *   · `ConfigAudit-CK3funPk.js`       → 审计策略设置（5 项）
 *   · `ConfigBranding-D33uVDpy.js`   → 界面设置（11 项）
 *   · `ConfigBackup-0nxF_Apk.js`      → 配置备份（3 项）
 *   · `ConfigClusterSync-Dnv6kbB8.js` → 集群缓存设置（11 项全局）
 *
 * 字段名与后端的差异（原版 i18n key ↔ 后端字段名）已在每条上标注。
 */

export type FieldKind =
  | 'bool'
  | 'json'
  | 'multiselect'
  | 'number'
  | 'select'
  /** 多行文本，每行一个字符串；保存时写回 string[]（后端字段是 []string）。 */
  | 'string-list'
  | 'text'
  | 'textarea';

export interface FieldSpec {
  /** 后端字段路径（支持 a.b 嵌套）。 */
  key: string;
  /** 原版页签中的中文标签（逐字取自原版 i18n）。 */
  label: string;
  /** 控件类型。 */
  kind: FieldKind;
  /** 下拉选项（select / multiselect）。 */
  options?: Array<{ label: string; value: any }>;
  /** 占位文本。 */
  placeholder?: string;
  /** 分组标题（原版的分区块）。 */
  section?: string;
}

const LOG_LEVELS = [
  { label: 'ERROR', value: 'ERROR' },
  { label: 'WARN', value: 'WARN' },
  { label: 'INFO', value: 'INFO' },
  { label: 'DEBUG', value: 'DEBUG' },
  { label: 'TRACE', value: 'TRACE' },
];

/** 页签 → 字段规格。 */
export const CONFIG_FIELD_SPECS: Record<string, FieldSpec[]> = {
  /** 日志参数设置（原版 5 项）。 */
  ConfigLogLevel: [
    {
      key: 'normalLevel',
      label: '常规日志级别',
      kind: 'select',
      options: LOG_LEVELS,
    },
    {
      key: 'allowedLowestLevel',
      label: '最低日志级别',
      kind: 'select',
      options: LOG_LEVELS,
    },
    {
      key: 'syncTaskLogLevel',
      label: '集群缓存同步任务日志级别',
      kind: 'select',
      options: LOG_LEVELS,
    },
    {
      key: 'logExceptionInStdout',
      label: '将错误堆栈输出到控制台',
      kind: 'bool',
    },
    {
      key: 'logExceptionInResponse',
      label: '将错误堆栈输出到响应报文',
      kind: 'bool',
    },
  ],

  /** 审计策略设置（原版 5 项；3 个规则集合是卡片列表，不是表单项）。 */
  ConfigAudit: [
    {
      key: 'enableDatabaseLogger',
      label: '将审计日志记录到数据库',
      kind: 'bool',
    },
    { key: 'monthsToReserve', label: '审计日志保留时长', kind: 'number' },
    { key: 'enableFileLogger', label: '将审计日志记录到文件', kind: 'bool' },
    { key: 'maxReqBodyLength', label: '请求体最大长度', kind: 'text' },
    { key: 'maxRespBodyLength', label: '响应体最大长度', kind: 'text' },
  ],

  /** 配置备份（原版 3 项）。 */
  ConfigBackup: [
    { key: 'enabled', label: '启用备份提醒', kind: 'bool' },
    { key: 'reminderIntervalDays', label: '提醒周期（天）', kind: 'number' },
    { key: 'criticalThresholdDays', label: '严重阈值（天）', kind: 'number' },
  ],

  /** 界面设置（原版 11 项）。 */
  ConfigBranding: [
    { key: 'title', label: '页面标题', kind: 'text' },
    { key: 'productName', label: '产品名称', kind: 'text' },
    { key: 'foot', label: '页尾信息', kind: 'text' },
    { key: 'favicon', label: '系统图标', kind: 'text' },
    { key: 'paletteId', label: '默认调色板', kind: 'text' },
    // 后端 ConfigBranding.terminalTheme 下的 5 个字段（config_system.go:310）。
    { key: 'terminalTheme.fontSize', label: '字体大小', kind: 'number' },
    { key: 'terminalTheme.lineHeight', label: '行间距', kind: 'number' },
    {
      key: 'terminalTheme.terminalTailLines',
      label: '日志行数',
      kind: 'number',
    },
    {
      key: 'terminalTheme.themeType',
      label: '主题类型',
      kind: 'select',
      options: [
        { label: '深色', value: 'dark' },
        { label: '浅色', value: 'light' },
      ],
    },
    { key: 'terminalTheme.themeName', label: '主题名称', kind: 'text' },
    { key: 'gaEnabled', label: '启用 Google Analytics', kind: 'bool' },
  ],

  /** 集群缓存设置（原版 11 项全局；每个「缓存对象」行再展开 5 项）。 */
  ConfigClusterSync: [
    {
      key: 'fsyncRestartProcessingTaskNotFinishedInMinutes',
      label: '全量同步任务超时时间',
      kind: 'number',
      section: '同步任务时间控制',
    },
    {
      key: 'fsyncDelayFailedTaskInMinutes',
      label: '全量同步任务失败重试间隔',
      kind: 'number',
    },
    {
      key: 'fsyncMaxDelayFailedTaskInMinutes',
      label: '全量同步任务失败重试有效期',
      kind: 'number',
    },
    {
      key: 'isyncWatchTimeoutInSeconds',
      label: '增量同步每轮次监听周期',
      kind: 'number',
    },
    {
      key: 'isyncWatchClientTimeoutInSeconds',
      label: '增量同步客户端监听截止时间（0 = 自动）',
      kind: 'number',
    },
    {
      key: 'isyncWathIntervalInSeconds',
      label: '增量同步每轮次间隔',
      kind: 'number',
    },
    {
      key: 'isyncRestartFullSyncForNotfinishedIncrementalSyncTaskInMinutes',
      label: '重置未完成的增量同步任务',
      kind: 'number',
    },
    {
      key: 'isyncRestartFullSyncForFailedIncrementalSyncTaskInMinutes',
      label: '重置失败的增量同步任务',
      kind: 'number',
    },
    {
      key: 'isyncRestartFullSyncForSuccessIncrementalSyncTaskInMinutes',
      label: '重置成功的增量同步任务',
      kind: 'number',
    },
    {
      key: 'isyncResumeBeforeFullSyncEnabled',
      label: '增量卡死时先续播 watch 再全量',
      kind: 'bool',
    },
    {
      key: 'isyncResumeAttemptsBeforeFullSync',
      label: '续播尝试次数（超过后转全量）',
      kind: 'number',
    },
  ],

  /**
   * 用户登录设置（原版 38 项 / 7 个分组）。
   *
   * 注意 i18n key ↔ 后端字段名不同的 5 处：
   *   initPwdValidDays → initPasswordValidDays、modifyPasswordValidDays → modifyPasswordValidDays、
   *   lockAccount → passwordPolicy.maxPasswordRetryCount、oidcEnable → enableOidc、
   *   oidcBackchannelEnabled → oidcBackchannelLogoutEnabled。
   */
  ConfigLogin: [
    {
      key: 'initPasswordValidDays',
      label: '初始密码有效时长',
      kind: 'number',
      section: '通用设置',
    },
    {
      key: 'modifyPasswordValidDays',
      label: '修改密码后有效时长',
      kind: 'number',
    },
    { key: 'sessionTimeoutInMinutes', label: '会话超时', kind: 'number' },
    { key: 'allowMultipleLogins', label: '允许多窗口登录', kind: 'bool' },
    {
      key: 'passwordPolicy.minLength',
      label: '密码最小长度',
      kind: 'number',
      section: '密码策略',
    },
    { key: 'passwordPolicy.maxLength', label: '密码最大长度', kind: 'number' },
    {
      key: 'passwordPolicy.requireUpperCase',
      label: '密码必须含大写字母',
      kind: 'bool',
    },
    {
      key: 'passwordPolicy.requireLowerCase',
      label: '密码必须含小写字母',
      kind: 'bool',
    },
    {
      key: 'passwordPolicy.requireNumber',
      label: '密码必须含数字',
      kind: 'bool',
    },
    {
      key: 'passwordPolicy.requireSpecialChar',
      label: '密码必须含特殊字符',
      kind: 'bool',
    },
    {
      key: 'passwordPolicy.maxPasswordRetryCount',
      label: '密码锁定',
      kind: 'number',
    },
    {
      key: 'passwordPolicy.passwordHistoryCount',
      label: '不重复历史密码数',
      kind: 'number',
    },
    {
      key: 'detailedLoginFailureMessages',
      label: '显示精确的登录失败原因',
      kind: 'bool',
      section: '登录失败提示',
    },
    { key: 'enableMfa', label: '启用 MFA', kind: 'bool', section: 'MFA 设置' },
    { key: 'mfaBindRequired', label: '强制绑定', kind: 'bool' },
    { key: 'mfaRecoveryCodesEnabled', label: '启用恢复码', kind: 'bool' },
    {
      key: 'enableOidc',
      label: '启用 OIDC 登录',
      kind: 'bool',
      section: 'OIDC SSO',
    },
    {
      key: 'oidcIssuerUri',
      label: '后端 Issuer URI',
      kind: 'text',
      placeholder: 'http://keycloak:8080/realms/kuboard',
    },
    {
      key: 'oidcIssuerExternalUri',
      label: '浏览器 Issuer URI',
      kind: 'text',
      placeholder: 'https://sso.example.com/realms/kuboard',
    },
    {
      // 后端 ConfigLogin.OidcAllowedOrigins 是 []string（config_login.go:60）：
      // 按文本编辑会把数组写成字符串 ⇒ 之后 GET 反序列化失败 500。
      key: 'oidcAllowedOrigins',
      label: '前端 Origin 白名单',
      kind: 'string-list',
      placeholder: '每行一个 Origin，如 https://kuboard.example.com',
    },
    { key: 'oidcClientId', label: 'Client ID', kind: 'text' },
    { key: 'oidcClientSecret', label: 'Client Secret', kind: 'text' },
    { key: 'oidcScopes', label: 'Scopes', kind: 'text' },
    { key: 'oidcDisplayName', label: '登录按钮文案', kind: 'text' },
    { key: 'oidcUsernameClaim', label: '用户名 Claim', kind: 'text' },
    { key: 'oidcEmailClaim', label: '邮箱 Claim', kind: 'text' },
    { key: 'oidcFullNameClaim', label: '姓名 Claim', kind: 'text' },
    { key: 'oidcTrustEmail', label: '信任 IdP 邮箱（合并账号）', kind: 'bool' },
    {
      key: 'oidcTrustIdpMfa',
      label: '信任 IdP MFA',
      kind: 'bool',
      section: 'OIDC MFA',
    },
    { key: 'oidcRequireMfa', label: '强制 MFA', kind: 'bool' },
    { key: 'oidcAcrValuesForMfa', label: 'MFA 对应 ACR Values', kind: 'text' },
    {
      key: 'oidcAuthTimeMaxAgeSeconds',
      label: 'Auth Time 最大间隔（秒）',
      kind: 'number',
    },
    {
      key: 'oidcSilentRefreshEnabled',
      label: '启用静默续期',
      kind: 'bool',
      section: 'IdP 主动登出',
    },
    {
      key: 'oidcSilentRefreshThresholdSeconds',
      label: '静默续期阈值（秒）',
      kind: 'number',
    },
    {
      key: 'oidcBackchannelLogoutEnabled',
      label: '启用 IdP 主动登出',
      kind: 'bool',
    },
    {
      key: 'enableUserRepositoryWebhook',
      label: '启用外部用户 Webhook',
      kind: 'bool',
    },
    {
      key: 'userRespositoryWebhookUrl',
      label: '外部用户 Webhook',
      kind: 'text',
      placeholder: '请填写外部用户 Webhook Url',
    },
  ],
};

/** 页签→ 表单标签宽度（原版各页签传入 320px / 180px / 125px）。 */
export const CONFIG_LABEL_WIDTH: Record<string, string> = {
  ConfigClusterSync: '320px',
  ConfigLogin: '320px',
  ConfigMcp: '320px',
};
