/**
 * 资源全景图 —— 数据源的「对象计数 / 是否已缓存」元信息。
 *
 * 为什么单独一个模块：这两份元信息来自**两个不同接口**
 * （`cluster-cache/cache-data-count` 与 `cluster-cache/cache-resources`），
 * 而弹层里每个源要同时用它们渲染「165」与「未缓存」角标。把这层映射做成
 * 纯函数，既能单测，也能让 index.vue 只关心「拿数据 → 查表」。
 *
 * 口径（对齐原版数据源弹层）：
 *   · 计数按 (apiGroup, resource) 归属，**集群级与命名空间级同键**；
 *   · 未缓存 = 该 (apiGroup, resource) 不在 cache-resources 清单里 ⇒ 原版标
 *     「未缓存」且不去取数（取也只会拿到空）。
 */

/** `cache-data-count` 的一行。 */
export interface RawCacheCount {
  /** API group（core 组为空串或 undefined）。 */
  apiGroup?: string;
  /** 对象数量。 */
  count?: number;
  /** 资源名（复数）。 */
  resource?: string;
}

/** `cache-resources` 的一行。 */
export interface RawCachedResource {
  /** API group（core 组为空串或 undefined）。 */
  apiGroup?: string;
  /** 资源名（复数）。 */
  resource?: string;
  /** 同步方式（原版用它区分全量/增量，这里只用于判定「在清单里」）。 */
  syncType?: string;
}

/** 源在两张表里的键：(apiGroup, resource)。 */
export function sourceKey(apiGroup: string, resource: string): string {
  return `${apiGroup || ''}/${resource}`;
}

/**
 * 「(apiGroup, resource) → 对象数量」索引。
 *
 * 同一键出现多行时取**最大值**（同一资源可能被不同 syncType 各报一次）。
 */
export function buildCountIndex(rows: RawCacheCount[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows ?? []) {
    const resource = String(row?.resource ?? '');
    if (!resource) continue;
    const key = sourceKey(String(row?.apiGroup ?? ''), resource);
    const count = Number(row?.count ?? 0);
    if (!Number.isFinite(count)) continue;
    const prev = out.get(key);
    if (prev === undefined || count > prev) out.set(key, count);
  }
  return out;
}

/** 「已缓存」集合：cache-resources 清单里的 (apiGroup, resource)。 */
export function buildCachedSet(rows: RawCachedResource[]): Set<string> {
  const out = new Set<string>();
  for (const row of rows ?? []) {
    const resource = String(row?.resource ?? '');
    if (!resource) continue;
    out.add(sourceKey(String(row?.apiGroup ?? ''), resource));
  }
  return out;
}

/** 一个数据源的元信息。 */
export interface SourceMeta {
  /** 是否已缓存（false ⇒ 弹层标「未缓存」）。 */
  cached: boolean;
  /** 对象数量（未知 ⇒ undefined，不渲染数字）。 */
  count: number | undefined;
}

/**
 * 查一个数据源的元信息。
 *
 * `known` 为空集合时（清单还没拿到 / 接口失败）**一律按已缓存**处理 ——
 * 否则接口抖一下就会把整张表标成「未缓存」，比不显示更误导。
 */
export function sourceMeta(
  apiGroup: string,
  resource: string,
  countIndex: Map<string, number>,
  cachedSet: Set<string>,
): SourceMeta {
  const key = sourceKey(apiGroup, resource);
  return {
    cached: cachedSet.size === 0 ? true : cachedSet.has(key),
    count: countIndex.get(key),
  };
}
