/**
 * 「批量打标签」的纯计算层（原版节点页工具条的 BatchLabelDialog）。
 *
 * 原版口径（43 实测，2026-12-09）：
 *   · 入口只在**节点**列表工具条：`删除 / 批量打标签 / 导出 CSV`；
 *   · 弹窗内每行 `键=值`，多个标签一次提交；
 *   · 提交走 PATCH 对象（只带 metadata.labels）⇒ **合并**语义：已有键被覆盖，
 *     未提及的键保持原样（不会像 PUT 整对象那样丢字段）。
 */

/** 解析结果。 */
export interface ParsedLabels {
  /** 合法的键值对。 */
  labels: Record<string, string>;
  /** 非法行（原样回显给用户，便于修正）。 */
  errors: string[];
}

/**
 * 解析「每行一个 键=值」的输入。
 *
 * 容忍：空行、行首尾空白、值里含 `=`（只按第一个 `=` 切分）。
 * 拒绝：没有 `=`、键为空、键或值含空白（Kubernetes 标签不允许空白）。
 */
export function parseLabelLines(text: string): ParsedLabels {
  const labels: Record<string, string> = {};
  const errors: string[] = [];
  for (const rawLine of (text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) {
      errors.push(line);
      continue;
    }
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (!key || /\s/.test(key) || /\s/.test(value)) {
      errors.push(line);
      continue;
    }
    labels[key] = value;
  }
  return { errors, labels };
}

/**
 * PATCH 体：只带 metadata.labels。
 *
 * ⚠️ 用 merge patch（application/json）而不是 strategies merge patch：
 * 前者对 labels 是**键级合并**，后者需要 listMergeKey 配置；apiserver 对
 * `{"metadata":{"labels":{...}}}` 的 merge patch 语义即「按添加/覆盖处理」。
 */
export function labelPatchBody(labels: Record<string, string>): {
  metadata: { labels: Record<string, string> };
} {
  return { metadata: { labels } };
}

/** 目标对象的 PATCH 路径（集合路径 + 名称）。 */
export function labelPatchPath(collectionPath: string, name: string): string {
  return `${collectionPath}/${encodeURIComponent(name)}`;
}
