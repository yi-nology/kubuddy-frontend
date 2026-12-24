/**
 * 审计策略规则模型（对齐后端 config_audit.go:115-162 / audit_write.go:333-403，#98）。
 *
 * 三种作用域规则的字段各不相同：
 *   - kuboard:   { action, verbs, apiGroup, resources?: string[] }
 *   - cluster:   { action, verbs, apiGroup, clusters: string[] }
 *   - namespace: { action, verbs, apiGroup, cluster: string, namespaces?: string[], resources?: string[] }
 *
 * ⚠️ 后端匹配（auditResourceMatched）：只有 `apiGroup === '*' 且 resources == nil`
 * 才是「通配全部资源」；写成 `resources: []`（非 nil 空切片）反而一个都不匹配。
 * ⇒ 空/通配字段一律**省略**，不输出空数组。
 */
export type Scope = 'cluster' | 'kuboard' | 'namespace';

export interface RuleRow {
  action: 'block' | 'pass';
  apiGroup: string;
  /** namespace 作用域：集群 uid 或 `*`。 */
  cluster: string;
  /** cluster 作用域：集群 uid 或 `*`（可多选）。 */
  clusters: string[];
  /** namespace 作用域：名称空间列表（cluster === '*' 时忽略）。 */
  namespaces: string[];
  /** kuboard / namespace 作用域：资源列表。 */
  resources: string[];
  verbs: string[];
}

export const AUDIT_SCOPES: Scope[] = ['kuboard', 'cluster', 'namespace'];

/** 作用域 ⇒ spec.data 里的规则数组键名。 */
export function rulesKey(scope: Scope): string {
  if (scope === 'cluster') return 'clusterRules';
  if (scope === 'namespace') return 'namespaceRules';
  return 'kuboardRules';
}

function cleanList(list: unknown): string[] {
  return (Array.isArray(list) ? list : [])
    .map((item) => String(item ?? '').trim())
    .filter((item) => item.length > 0);
}

/** 后端规则数组 ⇒ 页面可编辑行（保留多值 lists 与 namespace 的 cluster/namespaces）。 */
export function toRows(list: unknown): RuleRow[] {
  return (Array.isArray(list) ? list : []).map((raw: any) => ({
    action: raw?.action === 'block' ? 'block' : 'pass',
    apiGroup:
      typeof raw?.apiGroup === 'string' && raw.apiGroup ? raw.apiGroup : '*',
    cluster: typeof raw?.cluster === 'string' ? raw.cluster : '',
    clusters: cleanList(raw?.clusters),
    namespaces: cleanList(raw?.namespaces),
    resources: cleanList(raw?.resources),
    verbs: cleanList(raw?.verbs),
  }));
}

/** 页面可编辑行 ⇒ 后端规则数组（空/通配字段省略，不写 []）。 */
export function fromRows(scope: Scope, rows: RuleRow[]): Record<string, any>[] {
  return (rows ?? []).map((row) => {
    const resources = cleanList(row.resources);
    const out: Record<string, any> = {
      action: row.action,
      verbs: cleanList(row.verbs),
      apiGroup: String(row.apiGroup ?? '').trim() || '*',
    };
    if (scope === 'cluster') {
      out.clusters = cleanList(row.clusters);
      return out;
    }
    if (scope === 'kuboard') {
      if (resources.length > 0) out.resources = resources;
      return out;
    }
    // namespace：cluster 必填（默认通配 *）；cluster === '*' 时不写 namespaces。
    const cluster = String(row.cluster ?? '').trim() || '*';
    out.cluster = cluster;
    if (cluster !== '*') {
      const namespaces = cleanList(row.namespaces);
      if (namespaces.length > 0) out.namespaces = namespaces;
    }
    if (resources.length > 0) out.resources = resources;
    return out;
  });
}

/** 保存前校验（与后端 validateAuditRules 一致）；返回错误文案，null 表示通过。 */
export function validateRules(rows: Record<Scope, RuleRow[]>): null | string {
  for (const scope of AUDIT_SCOPES) {
    const list = rows[scope] ?? [];
    for (const [index, row] of list.entries()) {
      const where = `${scope} 规则 No.${index + 1}`;
      const apiGroup = String(row.apiGroup ?? '').trim();
      if (!apiGroup) return `${where}：apiGroup 不能为空`;
      if (cleanList(row.verbs).length === 0) {
        return `${where}：verbs 不能为空`;
      }
      if (scope === 'cluster') {
        if (cleanList(row.clusters).length === 0) {
          return `${where}：clusters 不能为空`;
        }
        continue;
      }
      if (scope === 'namespace') {
        const cluster = String(row.cluster ?? '').trim();
        if (!cluster) {
          return `${where}：cluster 不能为空（全部集群请填 *）`;
        }
        if (cluster !== '*' && cleanList(row.namespaces).length === 0) {
          return `${where}：cluster 非 * 时 namespaces 不能为空`;
        }
      }
      if (apiGroup !== '*' && cleanList(row.resources).length === 0) {
        return `${where}：apiGroup 非 * 时 resources 不能为空`;
      }
    }
  }
  return null;
}
