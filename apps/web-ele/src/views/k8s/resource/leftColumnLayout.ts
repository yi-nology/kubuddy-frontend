/**
 * 「发布版本」面板的宽度 / 断点纯计算层（原版 `leftColumnLayout-BQoOr--4.js` 逐字移植）。
 *
 * 原版导出的 6 个函数（打包最小化名 → 语义名）：
 *   · F(t) → columnMode(width)     : <960 chip / <1280 narrow / 否则 full
 *   · E()  → narrowWidth()         : 168（窄列固定宽）
 *   · o(t,n) → clampLeftWidth(w)   : 300..min(560, round(containerWidth*0.4))，缺省 375
 *   · L(t,n,r) → dragWidth(clientX, rootLeft, containerWidth) = clampLeftWidth(clientX - rootLeft)
 *   · N(t) → loadWidth(raw)        : localStorage 里读到的字符串/数字，不在 300..560 ⇒ 375
 *   · i(t) → clampNarrowish(t)     : round(t) 再 100..180（原版给窄列用的另一套夹取，默认 120）
 */
export const MODE_CHIP_MAX = 960;
export const MODE_NARROW_MAX = 1280;
export const HISTORY_WIDTH_MIN = 300;
export const HISTORY_WIDTH_MAX = 560;
export const HISTORY_WIDTH_DEFAULT = 375;
export const NARROW_COLUMN_WIDTH = 168;
/** 键盘左右键每次 16px（原版 nudge）。 */
export const NUDGE_STEP = 16;

/** localStorage 键（原版 deployment 面板 / statefulset 工作台各一份）。 */
export const DEPLOY_HISTORY_WIDTH_KEY = 'kuboard-deploy-history-width';
export const STS_HISTORY_WIDTH_KEY = 'kuboard-statefulset-history-width';

function positive(t: unknown): t is number {
  return typeof t === 'number' && Number.isFinite(t) && t > 0;
}

/** 容器宽 → 三态。宽度非法时按 full（原版 F()）。 */
export function columnMode(width: unknown): 'chip' | 'full' | 'narrow' {
  if (!positive(width)) return 'full';
  if (width < MODE_CHIP_MAX) return 'chip';
  if (width < MODE_NARROW_MAX) return 'narrow';
  return 'full';
}

/** 窄列固定宽（原版 E()）。 */
export function narrowWidth(): number {
  return NARROW_COLUMN_WIDTH;
}

/**
 * 左栏上限：容器宽的 40%，夹在 300..560 之间（原版 T()）。
 * 容器宽非法时返回 560。
 */
export function leftWidthLimit(containerWidth: unknown): number {
  if (!positive(containerWidth)) return HISTORY_WIDTH_MAX;
  return Math.min(
    HISTORY_WIDTH_MAX,
    Math.max(HISTORY_WIDTH_MIN, Math.round(containerWidth * 0.4)),
  );
}

/** 左栏宽度夹取（原版 o()）：缺省 375，再夹到 300..limit。 */
export function clampLeftWidth(
  width: unknown,
  containerWidth?: unknown,
): number {
  const limit = leftWidthLimit(containerWidth);
  const w =
    typeof width === 'number' && Number.isFinite(width)
      ? Math.round(width)
      : HISTORY_WIDTH_DEFAULT;
  return Math.max(HISTORY_WIDTH_MIN, Math.min(limit, w));
}

/** 拖拽时的左栏宽度（原版 L()）：指针 x 减容器左边界。 */
export function dragWidth(
  clientX: number,
  rootLeft: number,
  containerWidth: unknown,
): number {
  const x = Number.isFinite(clientX) ? clientX : 0;
  const left = Number.isFinite(rootLeft) ? rootLeft : 0;
  return clampLeftWidth(x - left, containerWidth);
}

/** localStorage 读出的原始值 → 合法宽度（原版 N()）：非法一律 375。 */
export function loadWidth(raw: unknown): number {
  const n =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw)
        : Number.NaN;
  if (!Number.isFinite(n) || n < HISTORY_WIDTH_MIN || n > HISTORY_WIDTH_MAX) {
    return HISTORY_WIDTH_DEFAULT;
  }
  return n;
}

/** 窄列宽度夹取（原版 i()）：round 后夹到 100..180，非法值 120。 */
export function clampColumnWidth(width: unknown): number {
  const n =
    typeof width === 'number' && Number.isFinite(width)
      ? Math.round(width)
      : 120;
  return Math.max(100, Math.min(180, n));
}
