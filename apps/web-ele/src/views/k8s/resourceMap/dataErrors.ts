/**
 * 资源全景图 —— 取数失败的分类。
 *
 * 为什么需要分类：一张「空图」有三种完全不同的真相（见 RESOURCEMAP-DESIGN §5）：
 *
 *   · `notcached` —— 集群同步没覆盖这个资源（服务端根本没有数据）；
 *   · `forbidden` —— 当前账号没有 list/get 权限（403）；
 *   · 真的为空    —— 请求成功但返回 0 条。
 *
 * 三者对用户意味着三种不同动作（等同步 / 找管理员 / 换筛选），所以不能一律
 * 吞成 `catch(() => [])` —— 那样用户只会看到「怎么是空的」。
 */

/** 取数失败的类别。 */
export type FetchFailure = 'forbidden' | 'notFound' | 'other';

/** 取数失败的一条记录（工具条横幅用）。 */
export interface FetchError {
  /** 失败类别。 */
  kind: FetchFailure;
  /** 资源名（复数，用于文案「无权限访问 X」）。 */
  resource: string;
  /** 已归一的文案。 */
  message: string;
}

/** 从 axios / fetch 风格错误里取 HTTP 状态码（取不到 ⇒ 0）。 */
export function errorStatus(error: unknown): number {
  const e = error as any;
  return Number(
    e?.response?.status ?? e?.status ?? e?.response?.data?.code ?? 0,
  );
}

/** 状态码 → 失败类别。 */
export function classifyStatus(status: number): FetchFailure {
  if (status === 403) return 'forbidden';
  if (status === 404) return 'notFound';
  return 'other';
}

/** 错误对象 → 失败类别。 */
export function classifyError(error: unknown): FetchFailure {
  return classifyStatus(errorStatus(error));
}

/** 归类一条失败记录（resource 由调用方补）。 */
export function toFetchError(error: unknown, resource: string): FetchError {
  const kind = classifyError(error);
  let message = `${resource} 加载失败`;
  if (kind === 'forbidden') {
    message = `无权限访问 ${resource}`;
  } else if (kind === 'notFound') {
    message = `${resource} 在当前集群不存在`;
  }
  return { kind, message, resource };
}

/** 去重（同一资源可能多个命名空间各失败一次）。 */
export function dedupeErrors(list: FetchError[]): FetchError[] {
  const seen = new Set<string>();
  const out: FetchError[] = [];
  for (const item of list) {
    const key = `${item.kind}:${item.resource}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** 「未缓存」提示文案（对齐原版 notCachedHint）。 */
export function notCachedHint(resources: string[]): string {
  if (resources.length === 0) return '';
  return `以下资源未缓存（性能提示）：${resources.join('、')}`;
}
