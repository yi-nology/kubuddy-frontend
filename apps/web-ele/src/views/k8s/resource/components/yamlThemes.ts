/**
 * YAML 只读编辑器的主题配色（对齐原版 KbCodeEditor 的 6 个 CodeMirror 主题）。
 *
 * 颜色取自原版 v4.3.7.1 线上实测 + CodeMirror 主题 CSS：
 *   material-palenight / nord / yonce（深色）、neo / base16-light / paraiso-light（浅色）。
 * 编辑器 chrome（背景 / 前景 / 行号 / 边栏 / 13px 字号 / 行高）与语法 token
 * （键 atom、字符串 string、关键字 keyword、数字 number、注释 comment、分隔符 meta）
 * 都按原版色板映射到 CodeMirror 6 的 HighlightStyle + 自定义 mark。
 */
import {
  HighlightStyle,
  syntaxHighlighting,
  syntaxTree,
} from '@codemirror/language';
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export type YamlThemeName =
  | 'base16-light'
  | 'material-palenight'
  | 'neo'
  | 'nord'
  | 'paraiso-light'
  | 'yonce';

interface YamlPalette {
  activeLine: string;
  atom: string;
  bg: string;
  comment: string;
  commentItalic?: boolean;
  cursor: string;
  dark: boolean;
  def: string;
  fg: string;
  gutterBg: string;
  gutterBorder: string;
  keyword: string;
  lineHeight: string;
  lineNum: string;
  meta: string;
  number: string;
  operator?: string;
  property: string;
  string: string;
  string2?: string;
  tag?: string;
  type?: string;
  variable?: string;
  variable2?: string;
  variableItalic?: boolean;
}

const PALETTES: Record<YamlThemeName, YamlPalette> = {
  'base16-light': {
    activeLine: '#dddcdc',
    atom: '#aa759f',
    bg: '#f5f5f5',
    comment: '#8f5536',
    cursor: '#505050',
    dark: false,
    def: '#d28445',
    fg: '#202020',
    gutterBg: '#f5f5f5',
    gutterBorder: 'none',
    keyword: '#ac4142',
    lineHeight: '19.5px',
    lineNum: '#b0b0b0',
    meta: '#202020',
    number: '#aa759f',
    property: '#90a959',
    string: '#f4bf75',
    string2: '#f4bf75',
    tag: '#ac4142',
    type: '#d28445',
    variable: '#90a959',
    variable2: '#6a9fb5',
  },
  'material-palenight': {
    activeLine: 'rgb(0 0 0 / 50%)',
    atom: '#f78c6c',
    bg: '#292d3e',
    comment: '#676e95',
    cursor: '#ffcc00',
    dark: true,
    def: '#82aaff',
    fg: '#a6accd',
    gutterBg: '#292d3e',
    gutterBorder: 'none',
    keyword: '#c792ea',
    lineHeight: '19.5px',
    lineNum: '#676e95',
    meta: '#ffcb6b',
    number: '#ff5370',
    operator: '#89ddff',
    property: '#c792ea',
    string: '#c3e88d',
    string2: '#f07178',
    tag: '#ff5370',
    type: '#f07178',
    variable: '#f07178',
    variable2: '#eeffff',
  },
  neo: {
    activeLine: 'transparent',
    atom: '#75438a',
    bg: '#f9fafb',
    comment: '#75787b',
    cursor: 'rgb(155 157 162 / 37%)',
    dark: false,
    def: '#1d75b3',
    fg: '#2e383c',
    gutterBg: 'transparent',
    gutterBorder: '10px solid transparent',
    keyword: '#1d75b3',
    lineHeight: '18.6875px',
    lineNum: '#e0e2e5',
    meta: '#2e383c',
    number: '#75438a',
    property: '#1d75b3',
    string: '#b35e14',
    tag: '#9c3328',
    type: '#1d75b3',
    variable: '#047d65',
  },
  nord: {
    activeLine: '#3b4252',
    atom: '#b48ead',
    bg: '#2e3440',
    comment: '#4c566a',
    cursor: '#f8f8f0',
    dark: true,
    def: '#8fbcbb',
    fg: '#d8dee9',
    gutterBg: '#2e3440',
    gutterBorder: 'none',
    keyword: '#81a1c1',
    lineHeight: '19.5px',
    lineNum: '#4c566a',
    meta: '#d8dee9',
    number: '#b48ead',
    operator: '#81a1c1',
    property: '#8fbcbb',
    string: '#a3be8c',
    tag: '#bf616a',
    type: '#d8dee9',
    variable: '#d8dee9',
  },
  'paraiso-light': {
    activeLine: '#cfd1c4',
    atom: '#815ba4',
    bg: '#e7e9db',
    comment: '#e96ba8',
    cursor: '#776e71',
    dark: false,
    def: '#f99b15',
    fg: '#41323f',
    gutterBg: '#e7e9db',
    gutterBorder: 'none',
    keyword: '#ef6155',
    lineHeight: '19.5px',
    lineNum: '#8d8687',
    meta: '#41323f',
    number: '#815ba4',
    property: '#48b685',
    string: '#fec418',
    tag: '#ef6155',
    type: '#f99b15',
    variable: '#48b685',
    variable2: '#06b6ef',
  },
  yonce: {
    activeLine: '#272727',
    atom: '#f39b35',
    bg: '#1c1c1c',
    comment: '#696d70',
    commentItalic: true,
    cursor: '#fc4384',
    dark: true,
    def: '#98e342',
    fg: '#d4d4d4',
    gutterBg: '#1c1c1c',
    gutterBorder: 'none',
    keyword: '#00a7aa',
    lineHeight: '19.5px',
    lineNum: '#777777',
    meta: '#d4d4d4',
    number: '#a06fca',
    operator: '#fc4384',
    property: '#d4d4d4',
    string: '#e6db74',
    string2: '#f39b35',
    tag: '#fc4384',
    type: '#a06fca',
    variable: '#d4d4d4',
    variable2: '#da7dae',
    variableItalic: true,
  },
};

function paletteOf(name?: string): YamlPalette {
  return (
    PALETTES[(name ?? 'base16-light') as YamlThemeName] ??
    PALETTES['base16-light']
  );
}

/** 原版 YAML 词法：数字 / true|false|on|off|yes|no 着色（普通字符串保持正文色）。 */
function literalMarks(p: YamlPalette) {
  const number = Decoration.mark({
    attributes: { style: `color: ${p.number}` },
  });
  const keyword = Decoration.mark({
    attributes: { style: `color: ${p.keyword}` },
  });
  const string = Decoration.mark({
    attributes: { style: `color: ${p.string}` },
  });
  const build = (view: EditorView) => {
    const builder = new RangeSetBuilder<Decoration>();
    const tree = syntaxTree(view.state);
    for (const range of view.visibleRanges) {
      tree.iterate({
        enter(node) {
          if (
            node.name === 'BlockLiteralContent' ||
            node.name === 'QuotedLiteral'
          ) {
            builder.add(node.from, node.to, string);
            return false;
          }
          if (node.name === 'Literal') {
            if (node.node.parent?.name === 'Key') return false;
            const text = view.state.sliceDoc(node.from, node.to);
            if (/^-?\d+(?:\.\d+)?$/.test(text)) {
              builder.add(node.from, node.to, number);
            } else if (/^(?:false|no|off|on|true|yes)$/i.test(text)) {
              builder.add(node.from, node.to, keyword);
            }
            return false;
          }
          return undefined;
        },
        from: range.from,
        to: range.to,
      });
    }
    return builder.finish();
  };
  return ViewPlugin.fromClass(
    class {
      decorations: ReturnType<typeof build>;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(update: {
        docChanged: boolean;
        view: EditorView;
        viewportChanged: boolean;
      }) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = build(update.view);
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
}

/** 生成某主题对应的 CodeMirror 6 扩展（主题 chrome + 语法高亮 + 词法 mark）。 */
export function yamlThemeExtensions(name?: string) {
  const p = paletteOf(name);
  const theme = EditorView.theme(
    {
      '&': {
        fontSize: '13px',
        height: '100%',
        backgroundColor: p.bg,
        color: p.fg,
      },
      '.cm-content': {
        caretColor: p.cursor,
        fontFamily: 'monospace',
      },
      '.cm-scroller': {
        fontFamily: 'monospace',
        lineHeight: p.lineHeight,
      },
      '.cm-gutters': {
        backgroundColor: p.gutterBg,
        color: p.lineNum,
        borderRight: p.gutterBorder,
      },
      '.cm-lineNumbers .cm-gutterElement': {
        minWidth: '20px',
        padding: '0 3px 0 5px',
        color: p.lineNum,
      },
      '.cm-activeLine': { backgroundColor: p.activeLine },
      '.cm-activeLineGutter': {
        backgroundColor: p.gutterBg,
        color: p.lineNum,
      },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: p.cursor },
    },
    { dark: p.dark },
  );
  const highlight = HighlightStyle.define([
    {
      tag: [tags.definition(tags.propertyName), tags.propertyName],
      color: p.atom,
    },
    { tag: [tags.string, tags.special(tags.string)], color: p.string },
    {
      tag: [tags.comment, tags.lineComment, tags.blockComment],
      color: p.comment,
      fontStyle: p.commentItalic ? 'italic' : undefined,
    },
    { tag: tags.keyword, color: p.keyword },
    {
      tag: [
        tags.meta,
        tags.separator,
        tags.punctuation,
        tags.squareBracket,
        tags.brace,
      ],
      color: p.meta,
    },
    { tag: tags.number, color: p.number },
    { tag: tags.operator, color: p.operator ?? p.keyword },
    { tag: tags.typeName, color: p.type ?? p.string2 ?? p.keyword },
    { tag: tags.attributeValue, color: p.string },
    { tag: tags.labelName, color: p.def },
    { tag: tags.invalid, color: p.keyword },
  ]);
  return [theme, syntaxHighlighting(highlight), literalMarks(p)];
}

export const YAML_THEME_NAMES: YamlThemeName[] = [
  'base16-light',
  'material-palenight',
  'neo',
  'nord',
  'paraiso-light',
  'yonce',
];
