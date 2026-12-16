/**
 * 资源全景图 —— 详情抽屉「YAML」页的文本生成。
 *
 * 口径对齐原版 DetailsDrawer 的 yaml tab（KbCodeEditor + Kd 过滤）：
 *   - 默认隐藏 metadata.managedFields 与 status（两个开关可切换）；
 *   - 缩进 2；长单行字符串（如 last-applied-configuration）按块标量输出，
 *     与 js-yaml.dump 的可读形态一致；
 *   - 顶层与 metadata 的键序按 Java HashMap 的桶序（ISSUE-163，见下方
 *     `javaHashMapOrder`），其余层级保留 Kubernetes 的原始顺序。
 */
import { dump } from 'js-yaml';
import { Document, isScalar, Scalar } from 'yaml';

export interface DetailYamlOptions {
  hideManagedFields?: boolean;
  hideStatus?: boolean;
}

/**
 * ISSUE-163：原版把对象塞进 Java `HashMap` 再输出，键序是**哈希桶序**而不是
 * 字母序（43 双侧实测：原版 ConfigMap 顶层 `metadata → apiVersion → data →
 * kind`，我们此前是字母序）。
 *
 * 复刻口径（2026-12-16 对原版 cluster-cache 50+ 个真实对象统计）：
 *   · 桶数 = Java `HashMap(Map)` 的口径：`tableSizeFor(size / 0.75 + 1)`；
 *   · 桶内次序 = 插入次序，插入次序取 Kubernetes 对象的规范字段序，且
 *     `kind` / `apiVersion` 在列表对象里是后补的（排在最后）；
 *   · 只对**顶层**与 **metadata** 生效；spec / status / containers 等
 *     嵌套结构保留 Kubernetes 原始字段序（实测 37/37 与原版一致）。
 */
const JAVA_HASH_CANONICAL_TOP = [
  'metadata',
  'spec',
  'data',
  'binaryData',
  'status',
  'immutable',
  'type',
  'stringData',
  'secrets',
  'imagePullSecrets',
  'automountServiceAccountToken',
  'rules',
  'roleRef',
  'subjects',
  'items',
  'template',
  'parameters',
  'webhooks',
  'replicas',
  'selector',
  'strategy',
  'minReadySeconds',
  'revisionHistoryLimit',
  'paused',
  'progressDeadlineSeconds',
  'suspend',
  'jobTemplate',
  'schedule',
  'concurrencyPolicy',
  'startingDeadlineSeconds',
  'successfulJobsHistoryLimit',
  'failedJobsHistoryLimit',
  'kind',
  'apiVersion',
];

const JAVA_HASH_CANONICAL_METADATA = [
  'name',
  'generateName',
  'namespace',
  'selfLink',
  'uid',
  'resourceVersion',
  'generation',
  'creationTimestamp',
  'deletionTimestamp',
  'deletionGracePeriodSeconds',
  'labels',
  'annotations',
  'ownerReferences',
  'finalizers',
  'managedFields',
];

/** Java `String.hashCode`（32 位有符号，这里按无符号取模）。 */
export function javaStringHash(text: string): number {
  // Java `String.hashCode`：h = h*31 + char，按 32 位有符号回绕。
  // 用 `>>> 0` 做 32 位回绕（数值在双精度内精确），最后转成无符号。
  let h = 0;
  for (let i = 0; i < text.length; i += 1) {
    h = (h * 31 + (text.codePointAt(i) ?? 0)) >>> 0;
  }
  return h >>> 0;
}

/** Java 8 `HashMap.hash`：高位异或到低位（spread）。 */
function javaSpread(hash: number): number {
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** `tableSizeFor`：向上取到 2 的幂（最小 1）。 */
export function tableSizeFor(capacity: number): number {
  let n = 1;
  while (n < capacity) n <<= 1;
  return n;
}

/**
 * 按 Java `HashMap` 的桶序重排一个对象的键（浅层，不递归）。
 *
 * `canonical` 决定桶内次序（插入次序）；未知键排在已知键之后。
 */
export function javaHashMapOrder<T extends Record<string, any>>(
  obj: T,
  canonical: string[],
): string[] {
  const keys = Object.keys(obj);
  if (keys.length < 2) return keys;
  // Java HashMap(Map) 的初始容量：tableSizeFor((int)(size / 0.75 + 1))。
  const cap = tableSizeFor(Math.floor(keys.length / 0.75 + 1));
  const rankOf = (key: string): number => {
    const i = canonical.indexOf(key);
    return i === -1 ? canonical.length : i;
  };
  const posOf = new Map(keys.map((k, i) => [k, i]));
  return keys.toSorted((a, b) => {
    const ba = javaSpread(javaStringHash(a)) & (cap - 1);
    const bb = javaSpread(javaStringHash(b)) & (cap - 1);
    if (ba !== bb) return ba - bb;
    const ra = rankOf(a);
    const rb = rankOf(b);
    if (ra !== rb) return ra - rb;
    return (posOf.get(a) ?? 0) - (posOf.get(b) ?? 0);
  });
}

/** 把对象的键按给定顺序重建（浅层）。 */
function reorderObject<T extends Record<string, any>>(
  obj: T,
  order: string[],
): T {
  const out: Record<string, any> = {};
  for (const key of order) out[key] = obj[key];
  return out as T;
}

function longInlineString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 80 &&
    value.includes(':') &&
    !value.includes('\n')
  );
}

function normalize(node: any): void {
  if (isScalar(node)) {
    if (longInlineString(node.value) && /[{}[]]/.test(node.value)) {
      node.type = Scalar.BLOCK_LITERAL;
    }
    return;
  }
  if (!node || !Array.isArray(node.items)) return;
  for (const item of node.items) {
    if (item && typeof item === 'object' && 'key' in item) {
      normalize(item.value);
    } else {
      normalize(item);
    }
  }
}

/**
 * 对象 → 详情抽屉 YAML 文本。
 *
 * 先克隆再按开关裁剪顶层字段（不改调用方对象）；序列化失败时退回 JSON。
 */
export function detailYaml(obj: any, options: DetailYamlOptions = {}): string {
  const { hideManagedFields = true, hideStatus = true } = options;
  let clone: any;
  try {
    clone = structuredClone(obj ?? {});
  } catch {
    // 含不可克隆值（函数 / Proxy 等）：退成浅拷贝 + metadata 浅拷贝，足够裁剪两个顶层字段。
    const src = obj && typeof obj === 'object' ? obj : {};
    clone = {
      ...src,
      metadata: src.metadata ? { ...src.metadata } : src.metadata,
    };
  }
  if (!clone || typeof clone !== 'object') clone = {};
  if (
    hideManagedFields &&
    clone.metadata &&
    typeof clone.metadata === 'object'
  ) {
    delete clone.metadata.managedFields;
  }
  if (hideStatus) delete clone.status;
  // ISSUE-163：顶层与 metadata 的键序按 Java HashMap 桶序（见文件头注释）。
  const ordered = reorderObject(
    clone,
    javaHashMapOrder(clone, JAVA_HASH_CANONICAL_TOP),
  );
  if (
    ordered.metadata &&
    typeof ordered.metadata === 'object' &&
    !Array.isArray(ordered.metadata)
  ) {
    ordered.metadata = reorderObject(
      ordered.metadata,
      javaHashMapOrder(ordered.metadata, JAVA_HASH_CANONICAL_METADATA),
    );
  }
  try {
    const doc = new Document(ordered);
    normalize(doc.contents);
    return doc.toString({ indent: 2, lineWidth: 0 }).trimEnd();
  } catch {
    try {
      return JSON.stringify(ordered, null, 2);
    } catch {
      return '';
    }
  }
}

/**
 * 对象 → 「复制」按钮写进剪贴板的 YAML 文本。
 *
 * ⚠️ 43 双侧实测（2026-12-17）：原版点「复制」写进剪贴板的是 js-yaml 的
 * **默认 `dump`** 输出——单引号串、按 80 列折行、末尾带换行；与编辑器里显示的
 * 那份（双引号、不折行、由 `detailYaml` 生成）是两个不同的序列化器。
 * 复刻直接调 js-yaml 4.1.1 的 `dump(obj)`（默认选项），对同一对象逐字节一致。
 *
 * 输入是**完整对象**（含 status / managedFields），不受「隐藏 ManagedFields /
 * 隐藏 Status」两个开关影响（开关只改编辑器显示）。
 */
export function copyYaml(obj: any): string {
  try {
    return dump(obj ?? {});
  } catch {
    try {
      return JSON.stringify(obj ?? {}, null, 2);
    } catch {
      return '';
    }
  }
}
