/**
 * YAML 文本级 diff（「对比 YAML」确认框的纯计算层）。
 *
 * 真相源：原版 kuboard v4.3.7.1 的「保存前对比 YAML」流程——
 *   KbCodeEditorDialog 保存时先弹确认框展示**改动行**，确认后才 PUT 回 apiserver；
 *   冲突（resourceVersion 已变）时走 compareAsYamlAndSave 再合并。
 *
 * 本仓只做**行级** diff：YAML 的改动在用户视角就是「哪几行被加/删」，
 * 与编辑器里看到的内容一一对应；不做字符级着色（那不是原版形态）。
 * 算法：对行数组做 LCS，再按段输出 add / del / context。
 */

/** 一行 diff 的结果类型。 */
export type DiffKind = 'add' | 'context' | 'del';

/** diff 的一行。 */
export interface DiffLine {
  /** 该行属于新增 / 删除 / 未变上下文。 */
  kind: DiffKind;
  /** 行内容（不含换行）。 */
  text: string;
}

/** diff 汇总（确认框标题用：「新增 N 行，删除 M 行」）。 */
export interface DiffSummary {
  added: number;
  removed: number;
}

/** 按行切分（保留末尾空行的语义：末尾换行不算一行）。 */
function splitLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines.at(-1) === '') lines.pop();
  return lines;
}

/**
 * 计算 before → after 的行级 diff。
 *
 * @param before 原始文本
 * @param after 编辑后的文本
 * @param context 每段改动前后保留的上下文行数（原版确认框约 3 行）
 */
export function diffLines(
  before: string,
  after: string,
  context = 3,
): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const n = a.length;
  const m = b.length;

  // LCS 长度表（n*m；YAML 对象量级下足够）
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => 0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    const curRow = dp[i] ?? [];
    const nextRow = dp[i + 1] ?? [];
    for (let j = m - 1; j >= 0; j -= 1) {
      curRow[j] =
        a[i] === b[j]
          ? (nextRow[j + 1] ?? 0) + 1
          : Math.max(nextRow[j] ?? 0, curRow[j + 1] ?? 0);
    }
  }

  const raw: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ kind: 'context', text: a[i] ?? '' });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      raw.push({ kind: 'del', text: a[i] ?? '' });
      i += 1;
    } else {
      raw.push({ kind: 'add', text: b[j] ?? '' });
      j += 1;
    }
  }
  while (i < n) {
    raw.push({ kind: 'del', text: a[i] ?? '' });
    i += 1;
  }
  while (j < m) {
    raw.push({ kind: 'add', text: b[j] ?? '' });
    j += 1;
  }

  if (context < 0) return raw;
  // 只保留改动附近的上下文，避免整份 YAML 铺满确认框
  const keep = raw.map((line) => line.kind !== 'context');
  const out: DiffLine[] = [];
  let lastEmitted = -1;
  for (let index = 0; index < raw.length; index += 1) {
    if (keep[index]) {
      const from = Math.max(0, index - context);
      for (let k = from; k <= index; k += 1) {
        const line = raw[k];
        if (line && k > lastEmitted) {
          out.push(line);
          lastEmitted = k;
        }
      }
      for (
        let k = index + 1;
        k <= Math.min(raw.length - 1, index + context);
        k += 1
      ) {
        const line = raw[k];
        if (line && k > lastEmitted) {
          out.push(line);
          lastEmitted = k;
        }
      }
    }
  }
  return out;
}

/** 改动计数（不含上下文）。 */
export function diffSummary(lines: DiffLine[]): DiffSummary {
  return {
    added: lines.filter((line) => line.kind === 'add').length,
    removed: lines.filter((line) => line.kind === 'del').length,
  };
}

/** 两份文本是否完全相同（完全相同就不必弹对比确认）。 */
export function isSameYaml(before: string, after: string): boolean {
  return before.replaceAll(/\r\n?/g, '\n') === after.replaceAll(/\r\n?/g, '\n');
}
