/**
 * 资源全景图 —— 详情抽屉「YAML」页的文本生成。
 *
 * 口径对齐原版 DetailsDrawer 的 yaml tab（KbCodeEditor + Kd 过滤）：
 *   - 默认隐藏 metadata.managedFields 与 status（两个开关可切换）；
 *   - 缩进 2；长单行字符串（如 last-applied-configuration）按块标量输出，
 *     与 js-yaml.dump 的可读形态一致；
 *   - 键序 = 传入对象自身的键序（后端 clusterObjectContent 已按原版 Java
 *     HashMap 迭代序输出，见 ISSUE-170）；前端不再重排。
 */
import { dump } from 'js-yaml';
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
  // ISSUE-170：不再在前端重排键序。原版的键序来自后端 Java HashMap 迭代序，
  // 复刻后端 clusterObjectContent 现在直接输出同一顺序（75 样本实测）；前端
  // 若再用旧的规范序模型重排，会把 158 个真实对象里的 80 个改错。
  const ordered = clone;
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
