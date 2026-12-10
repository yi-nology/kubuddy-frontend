/**
 * Kubernetes 资源数量（quantity）解析。
 *
 * metrics-server 的用量字段是带单位的字符串：
 *   · CPU：`"1279063977n"`（纳核）、`"349500000u"`（微核）、`"3495m"`（毫核）、`"3.5"`（核）；
 *   · 内存：`"2258168Ki"`、`"2.2Gi"`、`"2258168000"`（字节）。
 *
 * 原版用 BigNumber 做同一件事（Indicator.vue 里的 Vt）；这里用 Number + 单位换算，
 * 精度足够（占用率只到一位小数）。
 */
const SUFFIX_MULTIPLIER: Record<string, number> = {
  '': 1,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  k: 1000,
  K: 1000,
  M: 1000 ** 2,
  G: 1000 ** 3,
  T: 1000 ** 4,
  m: 1e-3,
  u: 1e-6,
  n: 1e-9,
};

/** 解析 quantity 字符串；无法解析时返回 0。 */
export function parseQuantity(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value !== 'string') {
    return 0;
  }
  const text = value.trim();
  if (text === '') {
    return 0;
  }
  const match = /^([0-9.]+)([A-Za-z]*)$/.exec(text);
  if (!match) {
    return 0;
  }
  const num = Number(match[1]);
  if (!Number.isFinite(num)) {
    return 0;
  }
  const suffix = match[2] ?? '';
  const multiplier = SUFFIX_MULTIPLIER[suffix];
  if (multiplier === undefined) {
    return 0;
  }
  return num * multiplier;
}
