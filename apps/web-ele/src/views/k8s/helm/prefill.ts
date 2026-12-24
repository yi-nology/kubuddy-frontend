/**
 * Helm 安装页预填契约（#90）。
 *
 * Chart 详情「安装此 Chart」→ 安装页：
 *   · 推荐参数：`{ repo, name, version, values }`（values 为 base64(UTF-8)）；
 *   · 大 values（>100KB）走 `sessionStorage['helm-prefill-values']`；
 *   · 兼容旧参数 `chart`（`repo/name` 或裸 name）。
 */
export const HELM_PREFILL_VALUES_KEY = 'helm-prefill-values';

export interface HelmPrefill {
  chart: string;
  repo: string;
  values?: string;
  version: string;
}

export interface PrefillQueryLike {
  chart?: unknown;
  name?: unknown;
  repo?: unknown;
  values?: unknown;
  version?: unknown;
}

export interface PrefillStorageLike {
  getItem(key: string): null | string;
  removeItem(key: string): void;
}

/** base64(UTF-8) ⇒ 原文本；解码失败返回 undefined。 */
export function decodeHelmValues(raw: string): string | undefined {
  try {
    const binary = atob(raw);
    const bytes = Uint8Array.from(binary, (ch) => ch.codePointAt(0) ?? 0);
    return new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
}

/** 从 query + sessionStorage 解析预填参数。 */
export function parseHelmPrefillQuery(
  query: PrefillQueryLike,
  storage?: PrefillStorageLike,
): HelmPrefill {
  const chartQuery = typeof query.chart === 'string' ? query.chart : '';
  const slash = chartQuery.indexOf('/');
  const chartRepo = slash > 0 ? chartQuery.slice(0, slash) : '';
  const chartName = slash > 0 ? chartQuery.slice(slash + 1) : chartQuery;
  const repo =
    typeof query.repo === 'string' && query.repo ? query.repo : chartRepo;
  const chart =
    typeof query.name === 'string' && query.name ? query.name : chartName;
  const version = typeof query.version === 'string' ? query.version : '';

  let values: string | undefined;
  if (storage) {
    try {
      const big = storage.getItem(HELM_PREFILL_VALUES_KEY);
      if (big !== null && big !== '') {
        values = big;
        storage.removeItem(HELM_PREFILL_VALUES_KEY);
      }
    } catch {
      // 隐私模式等场景 sessionStorage 不可用 ⇒ 忽略
    }
  }
  if (
    values === undefined &&
    typeof query.values === 'string' &&
    query.values
  ) {
    values = decodeHelmValues(query.values);
  }
  return { chart, repo, values, version };
}
