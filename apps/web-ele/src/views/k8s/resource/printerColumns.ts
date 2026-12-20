/**
 * CRD 的 additionalPrinterColumns ⇒ 表格列（对齐上游 CRD 资源列表页）。
 *
 * 上游真相源：原版 bundle `index-DYdIBwaa.js`（CRD 资源列表页），逐字语义：
 *
 *   ```
 *   const we = new Set(["name","age","namespace","cluster","clusterName",
 *                       "creationtimestamp","createTime","timezone",
 *                       "operation","alivetype","deletetime"]);   // 已由固定列覆盖的名字
 *   const Ce = ".metadata.creationTimestamp";
 *   const B  = 80;
 *
 *   function Pe(cols, wide = false) {                     // ⇒ 列定义
 *     for (const n of cols) {
 *       if (!n.name || !n.jsonPath) continue;
 *       if (we.has(n.name.toLowerCase())) continue;        // 与固定列重名 ⇒ 跳过
 *       if (n.jsonPath === Ce) continue;                   // 创建时间已有固定列
 *       if (!wide && (n.priority ?? 0) > 0) continue;      // priority>0 只在「完整列」显示
 *       ... prop: 'data.' + jsonPath.replace(/^\./,'').replace(/[\[\].]/g,'_')
 *           label: n.name, minWidth: 120, showOverflowTooltip: true
 *           headerRender: tooltip(n.description)
 *           render: type === 'date' ⇒ 时间组件，否则 Ae(取值, type)
 *     }
 *   }
 *
 *   function Ae(v, type) {                                // ⇒ 单元格文本
 *     if (v == null || v === '') return '-';
 *     if (type === 'integer' || type === 'number') return String(v);
 *     if (type === 'boolean') return String(v);
 *     const t = String(v); return t.length > B ? t.slice(0, B) + '…' : t;
 *   }
 *
 *   function me(obj, path) {                              // ⇒ JSONPath 取值（jsonpath 库）
 *     if (obj == null || !path || !path.startsWith('.')) return;
 *     const t = x({ path: '$' + path, json: obj });
 *     return t == null || (Array.isArray(t) && t.length === 0)
 *       ? undefined
 *       : Array.isArray(t) ? t[0] : t;                    // 多命中只取第一个
 *   }
 *   ```
 *
 * ⚠️ 上游用完整 jsonpath 库；复刻端只实现 **CRD 实际会用到的子集**：
 *    点号键 / 方括号下标 / 方括号引号键 / `[*]` 通配 / `[?(@.f=="v")]` 过滤。
 *    这四类在真实 CRD 上都能碰到（43 环境实测）：
 *      · `.status.conditions[?(@.type=="Accepted")].status`  （gatewayclasses）
 *      · `.status.addresses[*].value`                        （gateways）
 *      · `.spec.replicas` / `.metadata.creationTimestamp`     （prometheuses）
 *    遇到表达不了的写法返回 undefined（单元格显示 `-`），不假装取到值。
 */
import type { CrdPrinterColumn } from '#/api/core/cluster-cache-ext';

/**
 * 已由固定列覆盖的列名（小写比较）。
 *
 * 集合内容与上游 `we` 一致（上游按语义排、本文件按 lint 的字母序排 —— 顺序无语义）。
 */
const RESERVED_NAMES = new Set([
  'age',
  'alivetype',
  'cluster',
  'clustername',
  'createtime',
  'creationtimestamp',
  'deletetime',
  'name',
  'namespace',
  'operation',
  'timezone',
]);

/** 创建时间已有固定列（上游 `Ce`）。 */
const CREATION_TIMESTAMP_PATH = '.metadata.creationTimestamp';

/** 单元格文本最大长度，超出截断加省略号（上游 `B`）。 */
const MAX_CELL_TEXT = 80;

/** 列最小宽度（上游 `minWidth: 120`）。 */
const MIN_COLUMN_WIDTH = 120;

/** 一列 CRD 打印列在表格里的定义。 */
export interface PrinterColumnDef {
  /** 行上的扁平字段名（由 `printerColumnField` 生成）。 */
  field: string;
  /** JSONPath（取值用）。 */
  jsonPath: string;
  /** 列头文案。 */
  title: string;
  /** 表头提示（列说明）。 */
  titleHelp?: { content: string };
  /** 单元格值的处理方式。 */
  type: string;
}

/** JSONPath 令牌（本文件支持的子集）。 */
type PathToken =
  | { field: string; kind: 'where'; value: string }
  | { index: number; kind: 'index' }
  /** `[?(?(@.field=="value"))]` 形态的数组过滤。 */
  | { kind: 'key'; name: string }
  /** `[*]` 形态的通配（逐元素继续解析）。 */
  | { kind: 'wildcard' };

/** 空值判定（`== null` 的显式写法，避开 eqeqeq）。 */
function isNil(value: unknown): boolean {
  return value === null || value === undefined;
}

/**
 * 解析方括号里的过滤表达式 `[?(...)]`。
 *
 * 只支持两种写法（CRD 打印列的实际用法）：
 *   `[?(@.type=="Ready")]` 与 `[?(?(@.type=="Ready"))]`；
 * 比较运算符接受 `=` / `==` / `===`（两侧可带空格 —— 真实 CRD 里就是
 * `[?(@.type == 'Reconciled')]` 这种带空格、单引号的写法），
 * 值必须是引号包裹的字符串。
 * 其他写法（`&&`、数值比较、`=~` 等）返回 null ⇒ 调用方判定「表达不了」。
 */
function parseWhere(inner: string): null | { field: string; value: string } {
  if (!inner.startsWith('?(') || !inner.endsWith(')')) return null;
  let body = inner.slice(2, -1);
  if (body.startsWith('?(') && body.endsWith(')')) body = body.slice(2, -1);
  const matched = /^@\.([\w.$-]+)\s*={1,3}\s*(['"])(.*?)\2$/.exec(body);
  if (!matched) return null;
  return { field: matched[1] ?? '', value: matched[3] ?? '' };
}

/**
 * 把 `.a.b[0]['c'][*].d[?(@.k=="v")]` 解析成令牌数组。
 *
 * 遇到无法识别的片段 ⇒ 返回 null（调用方据此判定「表达不了」）。
 */
function parsePath(path: string): null | PathToken[] {
  const tokens: PathToken[] = [];
  let i = 0;
  while (i < path.length) {
    const ch = path[i];
    if (ch === '.') {
      i += 1;
      const start = i;
      while (i < path.length && path[i] !== '.' && path[i] !== '[') i += 1;
      const name = path.slice(start, i);
      if (name === '') return null;
      tokens.push({ kind: 'key', name });
      continue;
    }
    if (ch === '[') {
      const end = path.indexOf(']', i);
      if (end === -1) return null;
      const inner = path.slice(i + 1, end).trim();
      i = end + 1;
      if (inner === '*') {
        tokens.push({ kind: 'wildcard' });
        continue;
      }
      if (/^\d+$/.test(inner)) {
        tokens.push({ index: Number(inner), kind: 'index' });
        continue;
      }
      const quoted = /^(['"])(.*)\1$/.exec(inner);
      if (quoted) {
        tokens.push({ kind: 'key', name: quoted[2] ?? '' });
        continue;
      }
      const where = parseWhere(inner);
      if (where) {
        tokens.push({ ...where, kind: 'where' });
        continue;
      }
      return null;
    }
    return null;
  }
  return tokens;
}

/**
 * 逐令牌求值。
 *
 * 通配与过滤都会把「后续令牌」应用到每个元素上 ⇒ 返回值是数组，
 * 与 jsonpath 库的「多命中摊平成一个数组」一致。
 */
function evalTokens(current: any, tokens: PathToken[]): unknown {
  let remaining = tokens;
  for (;;) {
    if (isNil(current)) return undefined;
    const [token, ...rest] = remaining;
    if (!token) return current;
    if (token.kind === 'key') {
      current = current[token.name];
      remaining = rest;
      continue;
    }
    if (token.kind === 'index') {
      current = Array.isArray(current) ? current[token.index] : undefined;
      remaining = rest;
      continue;
    }
    if (!Array.isArray(current)) return undefined;
    if (token.kind === 'wildcard') {
      return current.map((item) => evalTokens(item, rest));
    }
    return current
      .filter((item) => item?.[token.field] === token.value)
      .map((item) => evalTokens(item, rest));
  }
}

/**
 * 按 JSONPath 取一个值（对齐上游 `me`）。
 *
 * 语义细节（与 jsonpath 库对齐）：
 *   - 路径里**没有**通配/过滤 ⇒ 结果是单值，原样返回（即使它本身是数组）；
 *   - 路径里**有**通配/过滤 ⇒ 结果是命中数组，只取第一个（上游 `t[0]`）。
 */
export function evalJsonPath(source: any, path: string): unknown {
  if (isNil(source) || !path || !path.startsWith('.')) return undefined;
  const tokens = parsePath(path);
  if (!tokens) return undefined;
  const value = evalTokens(source, tokens);
  const multi = tokens.some(
    (token) => token.kind === 'where' || token.kind === 'wildcard',
  );
  if (!multi) return value;
  if (!Array.isArray(value)) return value;
  return value.length === 0 ? undefined : value[0];
}

/** 单元格文本（对齐上游 `Ae`）。 */
export function formatPrinterCell(value: unknown, type: string): string {
  if (isNil(value) || value === '') return '-';
  if (type === 'boolean' || type === 'integer' || type === 'number') {
    return String(value);
  }
  const text = String(value);
  return text.length > MAX_CELL_TEXT
    ? `${text.slice(0, MAX_CELL_TEXT)}…`
    : text;
}

/**
 * JSONPath ⇒ 行字段名。
 *
 * 上游用 `'data.' + 只替换 [\[\].]`，因为 prop 在 vxe 里只是列的身份键、
 * 取值另有 render 函数走 jsonpath。复刻端把值**直接写成行的扁平属性**，
 * vxe 会按 `field` 自己取值 ⇒ 必须把 `?` `(` `@` `"` 等字符也换掉，
 * 否则 vxe 会把它们当路径语法解析、取到 undefined。
 */
export function printerColumnField(jsonPath: string): string {
  const safe = jsonPath.replace(/^\./, '').replaceAll(/[^\w$]+/g, '_');
  return `crd_${safe}`;
}

/**
 * 后端返回的打印列 ⇒ 表格列定义。
 *
 * @param columns 后端 crd-printer-columns 的返回
 * @param wide    是否「完整列」模式（false 时隐藏 priority > 0 的列）
 */
export function buildPrinterColumns(
  columns: CrdPrinterColumn[],
  wide: boolean,
): PrinterColumnDef[] {
  const out: PrinterColumnDef[] = [];
  const seen = new Set<string>();
  for (const col of columns ?? []) {
    const name = String(col?.name ?? '');
    const jsonPath = String(col?.jsonPath ?? '');
    if (!name || !jsonPath) continue;
    if (RESERVED_NAMES.has(name.toLowerCase())) continue;
    if (jsonPath === CREATION_TIMESTAMP_PATH) continue;
    if (!wide && Number(col?.priority ?? 0) > 0) continue;
    // 字段名做了激进归一 ⇒ 理论上可能撞名；撞了就加序号，绝不丢列
    let field = printerColumnField(jsonPath);
    if (seen.has(field)) field += `_${out.length}`;
    seen.add(field);
    const description = String(col?.description ?? '');
    out.push({
      field,
      jsonPath,
      title: name,
      ...(description ? { titleHelp: { content: description } } : {}),
      type: String(col?.type ?? '') || 'string',
    });
  }
  return out;
}

/**
 * 把打印列的取值写进已有行（就地写，返回同一个对象）。
 *
 * 行里的原始 K8s 对象在 `__raw`（见 columns.ts 的 `toRow`）。
 */
export function fillPrinterCells(
  row: Record<string, any>,
  columns: PrinterColumnDef[],
): Record<string, any> {
  const source = row?.__raw ?? row;
  for (const col of columns) {
    row[col.field] = formatPrinterCell(
      evalJsonPath(source, col.jsonPath),
      col.type,
    );
  }
  return row;
}

/** 列定义里给 vxe 的额外属性（宽度 / 溢出提示）。 */
export const PRINTER_COLUMN_EXTRA = {
  minWidth: MIN_COLUMN_WIDTH,
  showOverflowTooltip: true,
} as const;
