/**
 * 资源全景图 —— 详情抽屉「YAML」页的文本生成。
 *
 * 口径对齐原版 DetailsDrawer 的 yaml tab（KbCodeEditor + Kd 过滤）：
 *   - 默认隐藏 metadata.managedFields 与 status（两个开关可切换）；
 *   - 缩进 2；长单行字符串（如 last-applied-configuration）按块标量输出，
 *     与 js-yaml.dump 的可读形态一致。
 */
import { Document, isScalar, Scalar } from 'yaml';

export interface DetailYamlOptions {
  hideManagedFields?: boolean;
  hideStatus?: boolean;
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
  try {
    const doc = new Document(clone);
    normalize(doc.contents);
    return doc.toString({ indent: 2, lineWidth: 0 }).trimEnd();
  } catch {
    try {
      return JSON.stringify(clone, null, 2);
    } catch {
      return '';
    }
  }
}
