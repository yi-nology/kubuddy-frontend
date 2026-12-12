/**
 * 版本号比较（**零依赖** —— 供单测直接引入）。
 *
 * 单独成文件的原因：版本比较是纯逻辑，但「检测到新版本」的提示要引 element-plus
 * （其 CSS 在 node 环境下加载不了，见 apps/web-ele/src/composables/useNewVersionNotice.ts）。
 * 把纯函数放这里 ⇒ 单测不必 mock element-plus。
 */

/** 版本号归一：去掉 v 前缀与空白。 */
export function normalizeVersion(version: string): string {
  return (version ?? '').trim().replace(/^v/i, '');
}

/**
 * 比较两个点分版本号（只比数字段，缺位当 0）。
 *
 * 返回 1 = a 新于 b，-1 = a 旧于 b，0 = 相同。
 */
export function compareVersion(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * 是否该弹「检测到新版本」。
 *
 * 条件与原版一致：最新版本比当前版本新，且不等于已忽略的版本。
 */
export function shouldPromptForVersion(params: {
  current: string;
  ignored?: null | string;
  latest: string;
}): boolean {
  const { current, ignored, latest } = params;
  if (!latest) return false;
  if (ignored && normalizeVersion(ignored) === normalizeVersion(latest)) {
    return false;
  }
  return compareVersion(latest, current) > 0;
}
