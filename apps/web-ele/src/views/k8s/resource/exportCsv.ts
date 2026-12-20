/**
 * 前端拼 CSV —— 逐字复刻原版产物 `index-SI1CU9pZ.js` 的
 * `Ha` / `Xa` / `ht` / `oo` / `so` / `ft`（2026-12-14 取证）。
 *
 * 原版导出分两路（`zt` = 点「确认」的处理）：
 *   · scope = selected / page ⇒ **前端拼**（`$t`：用导出列的 `value` 取值
 *     ⇒ `oo(headers, rows)` ⇒ `so()` 生成 blob 下载）；
 *   · scope = filtered / all ⇒ **服务端**（POST /cluster-cache/export）。
 *
 * ⚠️ 复刻此前把前两档也改成了服务端，而服务端白名单只有 nodes/pods/deployments
 *    ⇒ 非专属资源导出直接 400（现网实测）⇒ 这里把「前端拼」这条路按原版逐字补回来。
 *    专属资源仍走服务端（保持「四档 CSV 逐字节一致」不回归）。
 */

/** CSV 文本前缀：UTF-8 BOM。 */
const CSV_BOM = String.fromCodePoint(65_279);

/** 原版转义判定：含逗号 / 引号 / CR / LF 时才加引号。 */
const NEEDS_QUOTE = /[",\r\n]/;

/**
 * 单元格转义（逐字照抄原版 `ht`）。
 *
 * · null / undefined ⇒ 空串；
 * · number ⇒ 非有限数 ⇒ 空串，否则 `String(n)`；
 * · boolean ⇒ "true" / "false"；
 * · Date ⇒ 非法日期 ⇒ 空串，否则 `toISOString()`；
 * · 其它类型 ⇒ 空串；
 * · 命中 `[",\r\n]` ⇒ 双引号包裹、内部引号翻倍。
 */
export function exportCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s: string;
  if (typeof value === 'string') {
    s = value;
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    s = String(value);
  } else if (typeof value === 'boolean') {
    s = value ? 'true' : 'false';
  } else if (value instanceof Date) {
    s = Number.isNaN(value.getTime()) ? '' : value.toISOString();
  } else {
    return '';
  }
  return NEEDS_QUOTE.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/**
 * 拼 CSV 文本（逐字照抄原版 `oo`）：
 * `BOM + 表头行 + CRLF + 逐行 CRLF`（**每行都带行尾 CRLF**，含最后一行）。
 */
export function buildCsvText(headers: string[], rows: unknown[][]): string {
  const lines: string[] = [headers.map((h) => exportCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((c) => exportCsvCell(c)).join(','));
  }
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}

/**
 * 按路径取值（逐字照抄原版 `Ha`）：`metadata.name` ⇒ `obj.metadata.name`。
 */
export function readPath(obj: unknown, path: string): unknown {
  if (!path) return undefined;
  let cur: any = obj;
  for (const seg of path.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[seg];
  }
  return cur;
}

/**
 * 取值 + 类型归一（逐字照抄原版 `Xa`）：
 * 只接受 string / number / boolean / Date；
 * Date ⇒ `toISOString()`（非法日期 ⇒ undefined），boolean ⇒ "true"/"false"。
 */
export function exportCsvValue(obj: unknown, path: string): unknown {
  const v = readPath(obj, path);
  const ok =
    typeof v === 'string' ||
    typeof v === 'number' ||
    typeof v === 'boolean' ||
    v instanceof Date;
  if (!ok) return undefined;
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? undefined : v.toISOString();
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return v;
}

/** 触发浏览器下载（逐字照抄原版 `gt`/`so`）。 */
export function downloadCsvBlob(fileName: string, text: string): void {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * 原版文件名口径（逐字照抄原版 `ft`）：
 * `{资源名}[-{范围}]-{yyyyMMdd-HHmmss}.csv`
 * （范围段为空时省略；非法文件名字符替换为 `-`）。
 */
export function exportCsvFileName(
  resource: string,
  scopeLabel: string,
  when: Date = new Date(),
): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${when.getFullYear()}${p(when.getMonth() + 1)}${p(when.getDate())}` +
    `-${p(when.getHours())}${p(when.getMinutes())}${p(when.getSeconds())}`;
  const sanitize = (s: string) =>
    s.replaceAll(/[\\/:*?"<>|\r\n\t]/g, '-').trim();
  const scopePart = scopeLabel ? `-${sanitize(scopeLabel)}` : '';
  return `${sanitize(resource)}${scopePart}-${stamp}.csv`;
}
