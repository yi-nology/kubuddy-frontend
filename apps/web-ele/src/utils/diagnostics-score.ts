/**
 * 平台健康诊断的四维评分（逐字移植原版 v4.3.7.1 的 `HealthScorePanel`）。
 *
 * 来源（本机原版构建产物，可复核）：
 *   kuboard-v4.3.7.1-source/frontend/dist/assets/js/HealthScorePanel-zc9vY-53.js
 *
 * **为什么放前端**：原版 `GET /api/health.kuboard.cn/v4/diagnostics` 的响应用**没有**
 * 任何评分字段（timestamp/platform/clusters/cacheResources/license/proxy/webSocket/
 * proxyProbe/maxRequestHeaderBytes/requestSizeFormula/requestSizeProbe/findings），
 * 分数是原版前端拿 findings + platform 现算的。复刻沿用同一做法，后端 payload 一个
 * 字段都不加（契约与原版一致）。
 *
 * 原版口径（照抄，逐项对齐，不得「改进」）：
 *   · 四维：可用性 / 同步 / 代理 / 安全，各自从 100 起扣，单维下限 0；
 *   · 扣分：critical −40、warning −10、info −2；severity 不在表里（含 ok）⇒ 不扣分；
 *   · 平台指标不可用：整个 platform 缺失 ⇒ 四维各 −15；
 *     否则 `database.max` 缺失 ⇒ 可用性 −15；`cacheProvider` 为空或 `schedulerLeader`
 *     为 null/undefined ⇒ 同步 −15；
 *   · 未登记的问题类型不扣分，只计入 `unscoredFindingCount`（页面单独提示）；
 *   · 综合评分 = 四维分数的**算术平均四舍五入**（`Math.round(sum/4)`）。
 */

/** 四个维度（原版 `M`，顺序即页面展示顺序）。 */
export const DIAG_DIMENSIONS = [
  { key: 'availability', label: '可用性' },
  { key: 'sync', label: '同步' },
  { key: 'proxy', label: '代理' },
  { key: 'security', label: '安全' },
] as const;

export type DiagDimensionKey = (typeof DIAG_DIMENSIONS)[number]['key'];

/** 严重程度扣分（原版 `A`）。 */
export const DIAG_SEVERITY_PENALTY: Record<string, number> = {
  critical: 40,
  info: 2,
  warning: 10,
};

/** 平台指标不可用的单维扣分（原版 `p`）。 */
export const DIAG_PLATFORM_PENALTY = 15;

/** 评分口径说明（原版 `scoreRule` 中文文案，逐字）。 */
export const DIAG_SCORE_FORMULA =
  '评分口径：严重 −40 / 警告 −10 / 提示 −2（单维度下限 0）；平台指标不可用每个维度 −15。未登记的问题类型不计分，仅在下方明细展示。';

/** 未登记类型的提示文案（原版 `scoreUnscored`，逐字）。 */
export function diagScoreUnscored(count: number): string {
  return `另有 ${count} 项未登记类型的问题未计入评分（仅展示）。`;
}

/**
 * finding id → 维度（原版 `C`，27 项，逐字照抄）。
 *
 * ⚠️ 这张表是原版口径的唯一来源：登记了新 finding 却没在这里登记，就会被判成
 * 「未登记类型」不计分（页面会提示）。
 */
export const DIAG_FINDING_DIMENSION: Record<string, DiagDimensionKey> = {
  'authority-cache-stale': 'availability',
  'backup-stale': 'security',
  'cluster-cache-unhealthy': 'availability',
  'db-pool-saturated': 'availability',
  'full-sync-slow': 'sync',
  'license-count-insufficient': 'security',
  'license-expired': 'security',
  'license-expiring': 'security',
  'menu-cache-age': 'availability',
  'menu-definition-changed': 'availability',
  'oidc-allowed-origins-empty': 'security',
  'oidc-client-secret-missing': 'security',
  'oidc-client-secret-unreadable': 'security',
  'oidc-issuer-invalid': 'security',
  'proxy-forwarded-proto-missing': 'proxy',
  'proxy-host-rewritten': 'proxy',
  'proxy-probe-failed': 'proxy',
  'proxy-probe-unreachable': 'proxy',
  'proxy-websocket-handshake-rejected': 'proxy',
  'proxy-websocket-upgrade-lost': 'proxy',
  'request-size-backend-default': 'proxy',
  'request-size-headroom-low': 'proxy',
  'request-size-probe-failed': 'proxy',
  'sync-degraded': 'sync',
  'sync-incremental-stalled': 'sync',
  'sync-task-failed': 'sync',
  'sync-watch-stuck': 'sync',
};

export interface DiagDimensionScore {
  findingCount: number;
  findingPenalty: number;
  id: DiagDimensionKey;
  platformPenalty: number;
  score: number;
}

export interface DiagScores {
  dimensions: DiagDimensionScore[];
  overall: number;
  reasons: string[];
  unscoredFindingCount: number;
}

/** finding id → 维度（原版 `F`）；未登记返回 null。 */
export function diagDimensionOf(id?: string): DiagDimensionKey | null {
  if (!id) {
    return null;
  }
  return DIAG_FINDING_DIMENSION[id] ?? null;
}

/** 单条 finding 的扣分（原版 `O`）：未登记的 severity ⇒ 0。 */
export function diagSeverityPenalty(severity?: string): number {
  return DIAG_SEVERITY_PENALTY[severity ?? ''] ?? 0;
}

/**
 * 平台指标不可用的扣分（原版 `z`）。
 *
 * 三段判定：platform 整体缺失 ⇒ 四维各 15；`database.max` 缺失 ⇒ 可用性 15；
 * `cacheProvider` 为空 / `schedulerLeader` 为 null ⇒ 同步 15。
 */
export function diagPlatformPenalties(
  platform?: null | Record<string, any>,
): Record<DiagDimensionKey, number> {
  const penalties: Record<DiagDimensionKey, number> = {
    availability: 0,
    proxy: 0,
    security: 0,
    sync: 0,
  };
  if (!platform) {
    return {
      availability: DIAG_PLATFORM_PENALTY,
      proxy: DIAG_PLATFORM_PENALTY,
      security: DIAG_PLATFORM_PENALTY,
      sync: DIAG_PLATFORM_PENALTY,
    };
  }
  const database = platform.database;
  if (!database || database.max === undefined || database.max === null) {
    penalties.availability += DIAG_PLATFORM_PENALTY;
  }
  const cacheProviderMissing = !platform.cacheProvider;
  const leaderUnknown =
    platform.schedulerLeader === undefined || platform.schedulerLeader === null;
  if (cacheProviderMissing || leaderUnknown) {
    penalties.sync += DIAG_PLATFORM_PENALTY;
  }
  return penalties;
}

/** 分数 → 色调（原版 `k`）：≥90 success、≥70 warning、否则 danger。 */
export function diagScoreTone(score: number): 'danger' | 'success' | 'warning' {
  if (score >= 90) {
    return 'success';
  }
  return score >= 70 ? 'warning' : 'danger';
}

/**
 * 计算四维评分与综合评分（原版 `T`）。
 *
 * @param findings 诊断接口返回的 findings（未过滤；severity==='ok' 的项天然不扣分）
 * @param platform 诊断接口返回的 platform 快照（缺失表示运行时指标不可用）
 */
export function computeDiagScores(
  findings: Array<{ id?: string; severity?: string }> = [],
  platform?: null | Record<string, any>,
): DiagScores {
  const platformPenalties = diagPlatformPenalties(platform);
  const buckets: Record<DiagDimensionKey, { count: number; penalty: number }> =
    {
      availability: { count: 0, penalty: 0 },
      proxy: { count: 0, penalty: 0 },
      security: { count: 0, penalty: 0 },
      sync: { count: 0, penalty: 0 },
    };
  const reasons: string[] = [];
  let unscoredFindingCount = 0;

  for (const finding of findings) {
    const penalty = diagSeverityPenalty(finding.severity);
    const dimension = diagDimensionOf(finding.id);
    if (dimension === null || penalty === 0) {
      if (dimension === null && (finding.severity ?? '') !== 'ok') {
        unscoredFindingCount += 1;
        reasons.push(
          `unscored:${finding.id ?? 'unknown'} (${finding.severity ?? 'unknown'})`,
        );
      }
      continue;
    }
    buckets[dimension].penalty += penalty;
    buckets[dimension].count += 1;
    reasons.push(`${dimension}:${finding.id} ×${penalty}`);
  }

  const dimensions = DIAG_DIMENSIONS.map((dim) => {
    const { count, penalty } = buckets[dim.key];
    const platformPenalty = platformPenalties[dim.key];
    if (platformPenalty > 0) {
      reasons.push(`${dim.key}:platform-unavailable ×${platformPenalty}`);
    }
    return {
      findingCount: count,
      findingPenalty: penalty,
      id: dim.key,
      platformPenalty,
      score: Math.max(0, 100 - penalty - platformPenalty),
    };
  });

  const average =
    dimensions.reduce((sum, item) => sum + item.score, 0) / dimensions.length;

  return {
    dimensions,
    overall: Math.round(average),
    reasons,
    unscoredFindingCount,
  };
}

/** 供页面取值：四维分数（`{availability, sync, proxy, security, overall}`）。 */
export interface DiagScoreView extends Record<string, number> {
  availability: number;
  overall: number;
  proxy: number;
  security: number;
  sync: number;
}

/** 把四维分数摊平成页面用的形状。 */
export function diagScoreView(scores: DiagScores): DiagScoreView {
  const view = {
    availability: 0,
    overall: scores.overall,
    proxy: 0,
    security: 0,
    sync: 0,
  };
  for (const dimension of scores.dimensions) {
    view[dimension.id] = dimension.score;
  }
  return view as DiagScoreView;
}

/** 未登记的 finding id 清单（页面「未计分项」提示用）。 */
export function diagUnscoredIds(
  findings: Array<{ id?: string; severity?: string }> = [],
): string[] {
  return findings
    .filter(
      (finding) =>
        (finding.severity ?? '') !== 'ok' &&
        diagDimensionOf(finding.id) === null,
    )
    .map((finding) => finding.id ?? 'unknown');
}
