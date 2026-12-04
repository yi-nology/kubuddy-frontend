/**
 * 平台健康诊断的 finding 文案表（逐字取自原版 v4.3.7.1 的中文 i18n）。
 *
 * 来源：kuboard-v4.3.7.1-source/frontend/dist/assets/js/zh-B69aLih8.js 的 `zh` 对象里
 * 的 `findingTitle`（28 条）与 `findingDetail`（28 条 + `backup-stale-never`）。
 * 两张表是脚本从原版产物里**原样抽取**的，不做改写。
 *
 * 渲染口径（原版 FindingList）：标题取 `findingTitle[id]`，正文取
 * `findingDetail[id]`（`backup-stale` 且 evidence.neverExported==='true' 时改用
 * `backup-stale-never`），模板里的 `{key}` 用 evidence 插值。
 * 时间类占位符按绝对时间格式化（原版 `c()`），字节类按 `formatBytes`。
 */
import { formatBytes, formatDateTime } from './diagnostics-format';

/** 时间类占位符（原版 `c(t, key)`）。 */
const TIME_KEYS = new Set([
  'authorityCacheCreatedAt',
  'lastBackupTime',
  'lastHeartbeatAt',
  'lastProgressAt',
  'lastTime',
  'latestAuthorityChangedAt',
  'menuLoadedAt',
  'probedAt',
]);

export const FINDING_TITLE: Record<string, string> = {
  'menu-definition-changed': '菜单定义已变更但缓存未刷新',
  'menu-cache-age': '菜单缓存较旧',
  'authority-cache-stale': '权限已变更但授权缓存未失效',
  'cluster-cache-unhealthy': '集群缓存不健康',
  'sync-task-failed': '同步任务失败',
  'sync-watch-stuck': '增量同步（watch）疑似中断',
  'sync-incremental-stalled': '增量同步进度停滞',
  'sync-degraded': '资源同步受限',
  'full-sync-slow': '全量同步耗时偏长',
  'license-expired': 'License 已过期',
  'license-expiring': 'License 即将过期',
  'license-count-insufficient': '可用集群额度不足',
  'db-pool-saturated': '数据库连接池接近饱和',
  'proxy-websocket-upgrade-lost': '反向代理未转发 WebSocket 升级头',
  'proxy-websocket-handshake-rejected': 'WebSocket 握手被拒绝',
  'proxy-forwarded-proto-missing': '反向代理未透传 X-Forwarded-Proto',
  'proxy-host-rewritten': '反向代理改写了 Host 头',
  'proxy-probe-failed': '反向代理探测未通过',
  'proxy-probe-unreachable': '反向代理未路由 /k8s-ws 路径',
  'request-size-backend-default': '请求长度上限仍是默认值',
  'request-size-headroom-low': '当前链路的请求长度预算偏紧',
  'request-size-probe-failed': '请求长度探测在最小尺寸就被拒绝',
  'backup-stale': '配置长时间未备份',
  'oidc-allowed-origins-empty': '已启用 OIDC，但前端 Origin 白名单为空',
  'oidc-issuer-invalid': 'OIDC Issuer URI 不完整或格式有误',
  'oidc-client-secret-unreadable': 'OIDC Client Secret 无法解密',
  'oidc-client-secret-missing': 'OIDC Client Secret 为空',
  'redis-key-prefix-unset': 'Redis key 未设置部署前缀',
};

export const FINDING_DETAIL: Record<string, string> = {
  'menu-definition-changed':
    'menu.yaml / menu-k8s.yaml 的内容与菜单缓存构建时不一致（缓存构建于 {menuLoadedAt}）。菜单不会自动刷新，需要手动清理菜单缓存。',
  'menu-cache-age':
    '菜单缓存已存在 {ageHours} 小时，建议清理一次以确保与最新菜单定义一致。',
  'authority-cache-stale':
    '角色 / 用户组最近一次变更于 {latestAuthorityChangedAt}，晚于当前授权缓存的创建时间 {authorityCacheCreatedAt}。当前用户可能仍在使用旧权限。',
  'cluster-cache-unhealthy':
    '集群 {clusterName} 的缓存健康状态为 {healthStatus}（{healthStatusReason}）。列表数据可能陈旧，定制资源（CRD）子菜单也可能缺失。',
  'sync-task-failed':
    '集群 {clusterName} 的 {apiGroup}/{resource} 同步失败（全量：{fullSyncStatus}，增量：{incrementalSyncStatus}）。',
  'sync-watch-stuck':
    '集群 {clusterName} 的 {apiGroup}/{resource} 增量同步仍处于 processing，但心跳已 {silentSeconds} 秒未更新，watch 很可能已断开。平台会在心跳停滞超过恢复窗口后自动重启该资源的全量同步；若长时间仍未恢复，可到该集群的「同步状态」页查看该任务的进度与日志。',
  'sync-incremental-stalled':
    '集群 {clusterName} 的 {apiGroup}/{resource} 增量同步仍处于 processing，但真实进度（写入缓存的最后时间）已 {stalledSeconds} 秒没有推进（最近进度 {lastProgressAt}，watch 心跳 {lastHeartbeatAt}，已完成 {cycleCount} 轮，缓存对象 {objectCount} 个）。心跳仍在刷新说明进程没死，更可能是任务行记账写入失败 —— 平台会在进度停滞超过恢复窗口后自动重启全量同步，多数情况下会自行恢复。注意：「重启全量同步」只重试失败 / 受限 / 卡死的同步任务，对这类仍处于 processing 的增量任务不生效（会提示「无需重试」）；若多次自动恢复后仍无进展，请到该集群的「同步状态」页查看任务日志，或联系管理员排查。',
  'full-sync-slow':
    '集群 {clusterName} 的 {apiGroup}/{resource} 全量同步耗时 {durationSeconds} 秒。',
  'sync-degraded':
    '集群 {clusterName} 的 {apiGroup}/{resource} 无法保持实时同步：单轮全量需约 {fullSyncMinutes} 分钟，而本集群的变更窗口只有约 {cacheWindowSeconds} 秒，因此每次同步完成后都会立即失效（当前对象数 {objectCount}，最近触发 {fullSyncCount} 次全量同步，最长稳定期 {longestStableMinutes} 分钟）。数据仍可查询，但会滞后。建议依次考虑：① 改为直查（不使用缓存）；② 提升数据库写入能力；③ 改为定时刷新并调大间隔。',
  'license-expired':
    'License 已于 {validUntil} 过期，请到「授权文件」页重新导入。',
  'license-expiring':
    'License 将于 {validUntil} 过期，剩余 {remainingDays} 天。',
  'license-count-insufficient':
    '可用集群额度 {capacity} 个（{countPerSite} 份 License + 每套免费 {freeQuota} 个），已导入集群 {clusterCount} 个。',
  'db-pool-saturated':
    '活跃连接 {active} / 上限 {max}，等待连接的线程 {pending} 个。平台整体响应会变慢。',
  'proxy-websocket-upgrade-lost':
    '反向代理把 WebSocket 升级头（Upgrade / Connection）吃掉了：后端在 WebSocket 路径上收到了带 Sec-WebSocket-Key 却没有 Upgrade 头的请求，共 {upgradeLostCount} 次（最近一次 {lastTime}，样本路径 {samplePath}）。终端、日志、文件浏览器将无法使用。请在代理上放行 WebSocket 升级（proxy_http_version 1.1 + Upgrade / Connection 头）。',
  'proxy-websocket-handshake-rejected':
    'WebSocket 握手被拒绝 {handshakeRejectedCount} 次（最近一次 {lastTime}，状态码 {lastStatus}）。常见原因是代理没有透传认证信息（Authorization 头 / access_token）。',
  'proxy-forwarded-proto-missing':
    '请求经过了反向代理（X-Forwarded-For: {xForwardedFor}），但代理没有设置 X-Forwarded-Proto。后端据此拼接 OIDC 回调地址时会把 https 写成 http，导致登录回环或页面资源被浏览器拦截。请在代理上补上 X-Forwarded-Proto。',
  'proxy-host-rewritten':
    '后端看到的 Host 是 {host}（IP 地址），说明代理把对外域名改写成了上游地址。这会影响 License 的按站点计数与 OIDC 回调白名单匹配。请让代理透传原始 Host 头。',
  'proxy-probe-failed':
    '浏览器侧探测未通过（结论 {status}）：请求到达后端 {reachedBackend}，WebSocket 升级头透传 {upgradeForwarded}，认证信息透传 {authForwarded}。请对照官方文档检查反向代理配置。',
  'proxy-probe-unreachable':
    '浏览器侧探测未通过（结论 {status}）：请求没有到达 Kuboard 后端，说明反向代理没有把 /k8s-ws 路径路由到后端。请为该路径配置转发规则，并放行 WebSocket 升级。',
  'request-size-backend-default':
    '服务端单次 HTTP 请求（请求行 + 请求头）的解析上限为 {limitText}（默认 {defaultLimitText}），约可同时选择 {approxNamespaces} 个名称空间。资源列表页多选名称空间后，请求会超过该上限并在鉴权之前被拒绝（HTTP 400），表现为列表打不开。把环境变量 KUBOARD_MAX_HTTP_REQUEST_HEADER_SIZE 调高（如 32KB）即可；前置 Nginx / 网关 / 云负载均衡的请求行与请求头长度限制需同步放宽。',
  'request-size-headroom-low':
    '浏览器实测：当前访问链路能接受的最长请求行约为 {acceptedText}（检测于 {probedAt}，入口 {browserHost}），折算约 {approxNamespaces} 个名称空间。超过这个数量多选名称空间时，列表请求会在鉴权之前被拒绝（HTTP 400 / 414）。请减少同时勾选的名称空间、改用搜索模式，或放宽前置代理的 large_client_header_buffers / 云负载均衡的请求长度限制。',
  'request-size-probe-failed':
    '浏览器实测：连 4 KB 的探测请求都在当前链路上被拒绝（状态 {status}，检测于 {probedAt}）。这通常意味着反向代理 / 云负载均衡对请求行或请求头有更严格的限制，或探测请求被安全策略拦截。请检查代理的 large_client_header_buffers、WAF / 安全组规则。',
  'backup-stale':
    '距上次导出配置快照已 {daysSinceLastBackup} 天（提醒周期 {reminderIntervalDays} 天，严重阈值 {criticalThresholdDays} 天）。配置快照是角色、用户组、用户、系统配置、集群等平台配置的还原依据，建议定期导出并妥善保存。',
  'backup-stale-never':
    '本平台从未导出过配置快照（提醒周期 {reminderIntervalDays} 天，严重阈值 {criticalThresholdDays} 天）。配置快照是角色、用户组、用户、系统配置、集群等平台配置的还原依据，建议立即导出一次并妥善保存。',
  'oidc-allowed-origins-empty':
    '已启用 OIDC 登录，但「前端 Origin 白名单」为空（当前 {allowedOriginsCount} 条）。此时所有 OIDC 登录都会在跳转 IdP 之前被拒绝，而登录页仍然显示 OIDC 按钮。请填写用户实际访问 Kuboard 的地址（协议 + 主机 + 端口），然后在 OIDC 配置卡片上点「开始自检」确认。',
  'oidc-issuer-invalid':
    'OIDC 的 Issuer 配置不完整：后端 Issuer URI 为 "{issuerUri}"，浏览器 Issuer URI 为 "{issuerExternalUri}"。后端 Issuer 为空会让所有 OIDC 端点返回 503；后端 Issuer 以 / 结尾会让 discovery 地址变成 //.well-known/openid-configuration，多数 IdP 会返回 404。',
  'oidc-client-secret-unreadable':
    '已保存的 OIDC Client Secret 无法解密（密文与当前加密密钥不匹配），通常是轮换过 JWT 私钥或 OIDC 加密密钥。此时登录会在到达 IdP 之前失败。请在 OIDC 配置卡片上重新填写一次 Client Secret 并保存。',
  'oidc-client-secret-missing':
    'OIDC Client Secret 为空。只有公共客户端可以这样配置；机密客户端（Keycloak 开启 client authentication、Azure AD、Okta 等）会在令牌交换阶段拒绝。',
  'redis-key-prefix-unset':
    '当前使用共享 Redis 缓存，但没有设置 key 前缀（环境变量 KUBOARD_CACHE_REDIS_KEY_PREFIX）。单套部署没有问题；若同一个 Redis database 上还运行着另一套 Kuboard，两套会互相干扰：只有一套能拿到调度 leader（另一套的同步调度与巡检停摆），菜单 / 权限 / 系统配置缓存互相覆盖，页面事件也会互相投递。请为每套部署设置独立前缀（如 prod、staging），或改用独立的 KUBOARD_CACHE_REDIS_DATABASE。切换前缀会让旧缓存不可见，必须在一次全量重启中完成（滚动升级期间新旧前缀并存，最长约 2 分钟会出现两套调度 leader）。',
};

/** 未登记详情时的兜底：把 evidence 摊成 `k=v`，不编造句子。 */
function evidenceSummary(evidence: Record<string, any>): string {
  const entries = Object.entries(evidence ?? {});
  if (entries.length === 0) {
    return '';
  }
  return entries
    .map(([key, value]) => {
      if (value === null || value === undefined) {
        return `${key}=`;
      }
      return `${key}=${typeof value === 'object' ? JSON.stringify(value) : String(value)}`;
    })
    .join(' · ');
}

/** 把 /config/health 的 finding 局部状态拼成页面用的上下文值。 */
function buildVars(evidence: Record<string, any>): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(evidence ?? {})) {
    if (value === null || value === undefined || value === '') {
      vars[key] = '-';
      continue;
    }
    vars[key] =
      typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  for (const key of TIME_KEYS) {
    if (evidence?.[key]) {
      vars[key] = formatDateTime(evidence[key]);
    }
  }
  if (evidence?.limitBytes !== undefined) {
    vars.limitText = formatBytes(evidence.limitBytes);
  }
  if (evidence?.defaultLimitBytes !== undefined) {
    vars.defaultLimitText = formatBytes(evidence.defaultLimitBytes);
  }
  if (evidence?.acceptedBytes !== undefined) {
    vars.acceptedText = formatBytes(evidence.acceptedBytes);
  }
  return vars;
}

/** 问题标题（原版 `findingTitle`）。 */
export function findingTitle(id?: string): string {
  const key = id ?? '';
  return FINDING_TITLE[key] ?? (id || '');
}

/** 问题详情（原版 `findingDetail` + evidence 插值）。 */
export function findingDetail(finding: {
  evidence?: Record<string, any>;
  id?: string;
}): string {
  const id = finding?.id ?? '';
  const evidence = finding?.evidence ?? {};
  const template =
    id === 'backup-stale' && String(evidence.neverExported ?? '') === 'true'
      ? FINDING_DETAIL['backup-stale-never']
      : FINDING_DETAIL[id];
  if (!template) {
    return evidenceSummary(evidence);
  }
  const vars = buildVars(evidence);
  return template.replaceAll(
    /\{(\w+)\}/g,
    (_, key: string) => vars[key] ?? '-',
  );
}

/** 该 finding 的主键（原版 `id:clusterUid`，用于按钮 loading 态）。 */
export function findingKey(finding: {
  evidence?: Record<string, any>;
  id?: string;
}): string {
  return `${finding?.id ?? ''}:${String(finding?.evidence?.clusterUid ?? '')}`;
}

/** 动作按钮文案（原版 `actionText` / `Se`）。 */
export function findingActionText(finding: {
  action?: { kind?: string; params?: Record<string, any> };
}): string {
  const kind = finding?.action?.kind;
  if (!kind) {
    return '执行修复';
  }
  if (kind === 'cache-evict') {
    const target = finding.action?.params?.target;
    if (target === 'menu') {
      return '清理菜单缓存';
    }
    if (target === 'authority') {
      return '清理授权缓存';
    }
    return '清理缓存';
  }
  if (kind === 'navigate') {
    const path = String(finding.action?.params?.path ?? '');
    if (path.startsWith('/cluster/')) {
      return '查看同步状态';
    }
    if (path.startsWith('/config/systemconfigs')) {
      return '去登录设置';
    }
    return '去备份';
  }
  const actions: Record<string, string> = {
    'cluster-ping': '检测连通性',
    'cluster-sync-restart': '重启全量同步',
  };
  return actions[kind] ?? '执行修复';
}
