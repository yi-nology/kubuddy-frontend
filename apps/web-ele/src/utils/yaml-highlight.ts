/**
 * YAML 分词高亮（对齐原版 Values 编辑器 CodeMirror yaml 模式的分段口径）。
 *
 * 为什么要自写：本仓没有 CodeMirror 依赖，而原版 Values 编辑器是 CodeMirror +
 * 6 套主题（跟随界面主题时固定 base16-light）。原版每个 token 是独立 span：
 *
 *   · key（含缩进）      ⇒ span.cm-atom
 *   · 冒号及冒号后空白    ⇒ span.cm-meta（原版正文字色，不额外着色）
 *   · true/false/yes/no  ⇒ span.cm-keyword
 *   · 数字               ⇒ span.cm-number
 *   · 引号串 / 块标量     ⇒ span.cm-string
 *   · 列表标记 “- ”       ⇒ span.cm-meta
 *   · 裸标量（docker.io） ⇒ 父 span 的文本节点（渲染层是 <span>，无类名）
 *   · 行尾注释 `# ...`    ⇒ span.cm-comment
 *
 * 口径证据：/tmp/segs_helm.json（原版 131 段）与 /tmp/helm_themes.json（6 套主题
 * 的实测配色，取自原版页面 computed style，不是凭记忆填的）。
 *
 * ★ 不变式：同一行内所有 token 的 text 直接拼接 **必须逐字等于原行**（缩进、行尾
 *   空白、引号都保留）。分词只决定着色，绝不改写内容 —— 编辑器提交的是原文，不是
 *   token 拼接结果。
 */

/** 一个高亮 token：cls 是着色类名（空串表示按正文字色）。 */
export interface YamlToken {
  /** `cm-atom` / `cm-meta` / `cm-keyword` / `cm-number` / `cm-string` / `cm-comment` / ``。 */
  cls: string;
  /** 原文片段（拼接后还原原行）。 */
  text: string;
}

/** YAML 布尔/null 字面量（CodeMirror yaml 模式按 keyword 处理的那一批）。 */
const BOOL_WORDS = new Set([
  'false',
  'no',
  'null',
  'off',
  'on',
  'true',
  'yes',
  '~',
]);

/** 数字字面量（整数 / 小数 / 科学计数 / 十六进制 / 八进制）。 */
const NUM_RE =
  /^[-+]?(?:0[xX][0-9a-fA-F]+|0[oO][0-7]+|(?:[0-9]+[.]?[0-9]*|[.][0-9]+)(?:[eE][-+]?[0-9]+)?)$/;

/** 编辑器主题（6 套，label 与原版下拉逐字一致）。 */
export interface EditorTheme {
  /** 是否为深色主题。 */
  dark: boolean;
  /** 下拉显示文案（含「（深色）」「（浅色）」前缀）。 */
  label: string;
  /** CodeMirror 主题名（与原版 `cm-s-*` 一致）。 */
  value: string;
  /** 配色（取自原版 computed style）。 */
  palette: EditorPalette;
}

/** 一套主题的配色。 */
export interface EditorPalette {
  atom: string;
  bg: string;
  comment: string;
  cursor: string;
  fg: string;
  gutterBg: string;
  gutterFg: string;
  keyword: string;
  meta: string;
  number: string;
  string: string;
}

/** 6 套编辑器主题（label 与原版下拉逐字一致，配色取自原版实测）。 */
export const EDITOR_THEMES: EditorTheme[] = [
  {
    dark: true,
    label: '（深色）material-palenight',
    palette: {
      atom: 'rgb(247, 140, 108)',
      bg: 'rgb(41, 45, 62)',
      comment: 'rgb(103, 110, 149)',
      cursor: 'rgb(255, 204, 0)',
      fg: 'rgb(166, 172, 205)',
      gutterBg: 'rgb(41, 45, 62)',
      gutterFg: 'rgb(103, 110, 149)',
      keyword: 'rgb(199, 146, 234)',
      meta: 'rgb(255, 203, 107)',
      number: 'rgb(255, 83, 112)',
      string: 'rgb(195, 232, 141)',
    },
    value: 'material-palenight',
  },
  {
    dark: true,
    label: '（深色）nord',
    palette: {
      atom: 'rgb(180, 142, 173)',
      bg: 'rgb(46, 52, 64)',
      comment: 'rgb(76, 86, 106)',
      cursor: 'rgb(248, 248, 240)',
      fg: 'rgb(216, 222, 233)',
      gutterBg: 'rgb(46, 52, 64)',
      gutterFg: 'rgb(76, 86, 106)',
      keyword: 'rgb(129, 161, 193)',
      meta: 'rgb(216, 222, 233)',
      number: 'rgb(180, 142, 173)',
      string: 'rgb(163, 190, 140)',
    },
    value: 'nord',
  },
  {
    dark: true,
    label: '（深色）yonce',
    palette: {
      atom: 'rgb(243, 155, 53)',
      bg: 'rgb(28, 28, 28)',
      comment: 'rgb(105, 109, 112)',
      cursor: 'rgb(252, 67, 132)',
      fg: 'rgb(212, 212, 212)',
      gutterBg: 'rgb(28, 28, 28)',
      gutterFg: 'rgb(119, 119, 119)',
      keyword: 'rgb(0, 167, 170)',
      meta: 'rgb(212, 212, 212)',
      number: 'rgb(160, 111, 202)',
      string: 'rgb(230, 219, 116)',
    },
    value: 'yonce',
  },
  {
    dark: false,
    label: '（浅色）neo',
    palette: {
      atom: 'rgb(117, 67, 138)',
      bg: 'rgb(249, 250, 251)',
      comment: 'rgb(117, 120, 123)',
      cursor: 'rgb(46, 56, 60)',
      fg: 'rgb(46, 56, 60)',
      gutterBg: 'transparent',
      gutterFg: 'rgb(224, 226, 229)',
      keyword: 'rgb(29, 117, 179)',
      meta: 'rgb(46, 56, 60)',
      number: 'rgb(117, 67, 138)',
      string: 'rgb(179, 94, 20)',
    },
    value: 'neo',
  },
  {
    dark: false,
    label: '（浅色）base16-light',
    palette: {
      atom: 'rgb(170, 117, 159)',
      bg: 'rgb(245, 245, 245)',
      comment: 'rgb(143, 85, 54)',
      cursor: 'rgb(80, 80, 80)',
      fg: 'rgb(32, 32, 32)',
      gutterBg: 'rgb(245, 245, 245)',
      gutterFg: 'rgb(176, 176, 176)',
      keyword: 'rgb(172, 65, 66)',
      meta: 'rgb(32, 32, 32)',
      number: 'rgb(170, 117, 159)',
      string: 'rgb(244, 191, 117)',
    },
    value: 'base16-light',
  },
  {
    dark: false,
    label: '（浅色）paraiso-light',
    palette: {
      atom: 'rgb(129, 91, 164)',
      bg: 'rgb(231, 233, 219)',
      comment: 'rgb(233, 107, 168)',
      cursor: 'rgb(119, 110, 113)',
      fg: 'rgb(65, 50, 63)',
      gutterBg: 'rgb(231, 233, 219)',
      gutterFg: 'rgb(141, 134, 135)',
      keyword: 'rgb(239, 97, 85)',
      meta: 'rgb(65, 50, 63)',
      number: 'rgb(129, 91, 164)',
      string: 'rgb(254, 196, 24)',
    },
    value: 'paraiso-light',
  },
];

/** 按主题名取配色；未知主题退回 base16-light。 */
export function editorPalette(name: string): EditorPalette {
  const hit = EDITOR_THEMES.find((t) => t.value === name);
  const fallback = EDITOR_THEMES.find((t) => t.value === 'base16-light');
  const theme = hit ?? fallback ?? EDITOR_THEMES[0];
  if (!theme) throw new Error('no editor theme available');
  return theme.palette;
}

/** 折叠空白（与原版抽取口径一致：`\s+` → 单空格、去首尾）。 */
function norm(text: string) {
  return text.replaceAll(/\s+/g, ' ').trim();
}

/** 从 `#` 处切出注释（引号内不算），返回注释起点；无注释返回 -1。 */
function commentIndex(text: string): number {
  let quote: null | string = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1] ?? ''))) return i;
  }
  return -1;
}

/** 把一行切成 key / 冒号 / 值三段；不是 `key: value` 形态返回 null。 */
function splitKey(
  text: string,
): null | { key: string; sep: string; value: string } {
  let quote: null | string = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    // 行内注释先于冒号出现 ⇒ 整行是标量 + 注释，不是 key
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1] ?? ''))) return null;
    if (
      ch === ':' &&
      (i + 1 >= text.length || /[ \t]/.test(text[i + 1] ?? ''))
    ) {
      let end = i + 1;
      while (end < text.length && (text[end] === ' ' || text[end] === '\t'))
        end++;
      return {
        key: text.slice(0, i),
        sep: text.slice(i, end),
        value: text.slice(end),
      };
    }
  }
  return null;
}

/** 推入一个「值」片段（含可选的行尾注释）。 */
function pushValue(tokens: YamlToken[], raw: string) {
  if (raw === '') return;
  const ci = commentIndex(raw);
  const valueText = ci >= 0 ? raw.slice(0, ci) : raw;
  const commentText = ci >= 0 ? raw.slice(ci) : '';
  const core = norm(valueText);
  let cls = '';
  if (core) {
    if (/^["']/.test(core) || /^[|>][-+\d]*$/.test(core)) {
      cls = 'cm-string';
    } else if (BOOL_WORDS.has(core.toLowerCase())) {
      cls = 'cm-keyword';
    } else if (NUM_RE.test(core)) {
      cls = 'cm-number';
    }
  }
  if (valueText !== '') tokens.push({ cls, text: valueText });
  if (commentText !== '') tokens.push({ cls: 'cm-comment', text: commentText });
}

/** 切一行 YAML。 */
function tokenizeLine(line: string): YamlToken[] {
  const tokens: YamlToken[] = [];
  if (!line.trim()) return tokens;

  const indentMatch = /^[ \t]*/.exec(line);
  let prefix = indentMatch ? indentMatch[0] : '';
  let rest = line.slice(prefix.length);

  // 整行注释
  if (rest.startsWith('#')) {
    tokens.push({ cls: 'cm-comment', text: prefix + rest });
    return tokens;
  }

  // 列表标记（支持 “- - x” 多层），缩进折进第一个标记里，与原版一致
  for (;;) {
    const m = /^-(?:[ \t]+|$)/.exec(rest);
    if (!m) break;
    tokens.push({ cls: 'cm-meta', text: prefix + m[0] });
    prefix = '';
    rest = rest.slice(m[0].length);
  }
  if (!rest) return tokens;

  const parts = splitKey(rest);
  if (parts) {
    tokens.push(
      { cls: 'cm-atom', text: prefix + parts.key },
      { cls: 'cm-meta', text: parts.sep },
    );
    pushValue(tokens, parts.value);
    return tokens;
  }

  pushValue(tokens, prefix + rest);
  return tokens;
}

/** 把整段 YAML 切成「每行一组 token」（行数与原文严格一致）。 */
export function tokenizeYaml(text: string): YamlToken[][] {
  return text.split('\n').map((line) => tokenizeLine(line));
}
