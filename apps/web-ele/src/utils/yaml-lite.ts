import { parse as parseYaml } from 'yaml';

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

/**
 * 解析配置快照文本（JSON 或 YAML）—— 对齐原版 `index-p0dlnnbI.js` 的 `Oe(content, fileName)`。
 *
 * 原版口径：
 *   1. 空文本 ⇒ 抛错「文件内容为空」；
 *   2. 先试 `JSON.parse`，失败回退 YAML 解析（原版导出格式可选 JSON/YAML，导入必须两种都能读，
 *      否则「导出 YAML → 再导入」会断环）；
 *   3. 根节点必须是对象（非 null、非数组）⇒ 否则抛错「快照文件的根节点必须是一个对象」。
 */
export function parseSnapshotText(text: string): Record<string, any> {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) throw new Error('文件内容为空');
  let parsed: unknown;
  let jsonMessage = '';
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    jsonMessage = (error as Error)?.message ?? String(error);
  }
  if (jsonMessage) {
    try {
      parsed = parseYaml(trimmed);
    } catch (error) {
      const yamlMessage = (error as Error)?.message ?? String(error);
      throw new Error(`${jsonMessage} / ${yamlMessage}`, { cause: error });
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('快照文件的根节点必须是一个对象');
  }
  return parsed as Record<string, any>;
}
