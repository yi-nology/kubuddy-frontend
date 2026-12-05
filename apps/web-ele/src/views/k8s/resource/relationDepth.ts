/**
 * 关系图深度的口径（纯函数 + localStorage，便于单测）。
 *
 * 原版对应物（`KbResourceRelationPanel-CoGeMd9h.js`，minified 名字）：
 *   `const Xt=1,qt=5,Fe=3,Qt=new Set(["deployment","deployments","statefulset","statefulsets","daemonset","daemonsets","service","services","ingress","ingresses"])`
 *   `Zt(kind)` → `Qt.has(kind.toLowerCase()) ? 4 : Fe`
 *   `en(v)`    → 整数且落在 [Xt, qt]
 *   `tn(stored, kind)` → 存的合法就用存的，否则用 `Zt(kind)`
 * 面板键：`kuboard-relation-depth`（深度记忆）、`kuboard-relation-depth-tip-seen`（提示条只看一次）。
 *
 * 也就是说：**默认深度是 3；Deployment / StatefulSet / DaemonSet / Service / Ingress
 * 这五类默认展开到 4**（原版提示文案「可直接看到 Ingress」就是为这一档写的）。
 */

/** 深度下限（原版 `Xt`）。 */
export const RELATION_DEPTH_MIN = 1;
/** 深度上限（原版 `qt`）。 */
export const RELATION_DEPTH_MAX = 5;
/** 除下面那五类之外的默认深度（原版 `Fe`）。 */
export const RELATION_DEFAULT_DEPTH = 3;
/** 五类「深一层」对象的默认深度。 */
export const RELATION_DEEP_DEFAULT_DEPTH = 4;

/** 深度可选项（原版面板 1–5）。 */
export const RELATION_DEPTHS = [
  RELATION_DEPTH_MIN,
  2,
  3,
  RELATION_DEEP_DEFAULT_DEPTH,
  RELATION_DEPTH_MAX,
] as const;

/**
 * 默认展开到 4 层的 kind（原版 `Qt`，逐字复制，单复数都在里面）。
 *
 * 为什么是这五类：它们的下游正好是「Ingress → Service → EndpointSlice → Pod」这样的
 * 长链条，深度 3 看不到 Ingress 之后的层。
 */
export const RELATION_DEEP_DEFAULT_KINDS: ReadonlySet<string> = new Set([
  'daemonset',
  'daemonsets',
  'deployment',
  'deployments',
  'ingress',
  'ingresses',
  'service',
  'services',
  'statefulset',
  'statefulsets',
]);

/** 深度记忆键（原版 `c`）。 */
export const RELATION_DEPTH_STORAGE_KEY = 'kuboard-relation-depth';
/** 深度提示条「已看过」键（原版 `i`）。 */
export const RELATION_DEPTH_TIP_STORAGE_KEY = 'kuboard-relation-depth-tip-seen';

/** 是否是合法深度（原版 `en`）：整数且 1–5。 */
export function isValidRelationDepth(value: unknown): boolean {
  const n = Number(value);
  return (
    Number.isInteger(n) && n >= RELATION_DEPTH_MIN && n <= RELATION_DEPTH_MAX
  );
}

/** 某 kind 的默认深度（原版 `Zt`）：五类深对象 4，其余 3。 */
export function defaultDepthForKind(kind?: string): number {
  if (!kind) return RELATION_DEFAULT_DEPTH;
  return RELATION_DEEP_DEFAULT_KINDS.has(String(kind).trim().toLowerCase())
    ? RELATION_DEEP_DEFAULT_DEPTH
    : RELATION_DEFAULT_DEPTH;
}

/**
 * 解析初始深度（原版 `tn(stored, kind)`）：存的合法就尊重用户上次的选择，
 * 否则按当前 kind 的默认值。
 */
export function resolveRelationDepth(stored: unknown, kind?: string): number {
  return isValidRelationDepth(stored)
    ? Number(stored)
    : defaultDepthForKind(kind);
}

/** 只用到 getItem / setItem 的存储面（便于单测注入，也便于在 node 环境跑）。 */
export interface RelationDepthStorage {
  getItem: (key: string) => null | string;
  setItem: (key: string, value: string) => void;
}

/**
 * 取浏览器 localStorage；不可用（node 环境、隐私模式、被禁用）时返回 null。
 *
 * 每次调用现取，不在模块顶层解引用 —— 顶层解引用会让「没有 localStorage 的环境」
 * 直接抛错，连纯函数都用不了。
 */
export function defaultDepthStorage(): null | RelationDepthStorage {
  try {
    const store = (globalThis as { localStorage?: RelationDepthStorage })
      .localStorage;
    return store ?? null;
  } catch {
    return null;
  }
}

/** 读上次的深度；无值、非法或读不到（隐私模式等）一律返回 null。 */
export function readStoredRelationDepth(
  store: null | RelationDepthStorage = defaultDepthStorage(),
): null | number {
  if (!store) return null;
  try {
    const raw = store.getItem(RELATION_DEPTH_STORAGE_KEY);
    return isValidRelationDepth(raw) ? Number(raw) : null;
  } catch {
    return null;
  }
}

/** 记住深度（原版 `watch(depth)` 里写 localStorage，写失败静默）。 */
export function writeStoredRelationDepth(
  depth: number,
  store: null | RelationDepthStorage = defaultDepthStorage(),
): void {
  if (!store) return;
  try {
    store.setItem(RELATION_DEPTH_STORAGE_KEY, String(depth));
  } catch {
    /* 隐私模式 / 存储被禁用：记不住就算了，不影响看图 */
  }
}

/**
 * 深度提示条是否已看过。
 *
 * 与原版 `we()` 一致：**读不到时返回 true**（当作已看过），这样存储不可用的环境里
 * 不会每次进面板都弹一次关不掉的提示。
 */
export function readDepthTipSeen(
  store: null | RelationDepthStorage = defaultDepthStorage(),
): boolean {
  if (!store) return true;
  try {
    return store.getItem(RELATION_DEPTH_TIP_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

/** 标记提示条已看过（原版 `ce()`）。 */
export function markDepthTipSeen(
  store: null | RelationDepthStorage = defaultDepthStorage(),
): void {
  if (!store) return;
  try {
    store.setItem(RELATION_DEPTH_TIP_STORAGE_KEY, '1');
  } catch {
    /* 同上：记不住只是下次还会提示一次 */
  }
}
