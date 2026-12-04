/**
 * 极简 YAML 序列化（只用在本仓的配置快照导出上）。
 *
 * 为什么自己写：本 app 没有 js-yaml 依赖，而快照对象只含
 * map / array / string / number / bool / null，用不到 YAML 全量语法。
 */
function quote(s: string): string {
  if (s === '') return "''";
  if (/^[\w./*-][\w\s./*:+-]*$/.test(s) && !/^(true|false|null|~|\d)$/i.test(s))
    return s;
  return JSON.stringify(s);
}

function scalar(v: any): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  return quote(String(v));
}

function walk(value: any, indent: number): string {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item && typeof item === 'object')
          return `${pad}-\n${walk(item, indent + 1).replaceAll(
            new RegExp(`^${pad}`, 'gm'),
            `${pad}  `,
          )}`;
        return `${pad}- ${scalar(item)}`;
      })
      .join('\n');
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    return entries
      .map(([k, v]) => {
        if (v && typeof v === 'object') {
          const empty = Array.isArray(v)
            ? v.length === 0
            : Object.keys(v).length === 0;
          if (empty) return `${pad + k}: ${Array.isArray(v) ? '[]' : '{}'}`;
          return `${pad + k}:\n${walk(v, indent + 1)}`;
        }
        return `${pad + k}: ${scalar(v)}`;
      })
      .join('\n');
  }
  return pad + scalar(value);
}

/** 把对象序列化成 YAML 文本。 */
export function toYaml(value: any): string {
  return `${walk(value, 0)}\n`;
}
