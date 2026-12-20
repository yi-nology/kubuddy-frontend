import type { Linter } from 'eslint';

import { interopDefault } from '../util';

const rulesCoveredByOxlint = new Set([
  'unicorn/consistent-function-scoping',
  'unicorn/no-process-exit',
  'unicorn/prefer-global-this',
  'unicorn/prefer-module',
]);

export async function unicorn(): Promise<Linter.Config[]> {
  const pluginUnicorn = await interopDefault(import('eslint-plugin-unicorn'));
  const recommendedRules = Object.fromEntries(
    Object.entries(pluginUnicorn.configs.recommended.rules ?? {}).filter(
      ([ruleName]) => !rulesCoveredByOxlint.has(ruleName),
    ),
  );

  return [
    {
      // ESLint 10 会校验规则的 language 元数据；unicorn 不支持 jsonc/yml 等非 JS 语言
      files: ['**/*.?([cm])[jt]s?(x)', '**/*.vue'],
      plugins: {
        unicorn: pluginUnicorn,
      },
      rules: {
        ...recommendedRules,

        'unicorn/better-regex': 'off',
        'unicorn/consistent-destructuring': 'off',
        'unicorn/expiring-todo-comments': 'off',
        'unicorn/filename-case': 'off',
        'unicorn/import-style': 'off',
        'unicorn/no-null': 'off',
        'unicorn/no-useless-undefined': 'off',
        'unicorn/prefer-at': 'off',
        'unicorn/prefer-dom-node-text-content': 'off',
        // eslint-plugin-unicorn v81 将 ignoreUsedVariables: true 改为 checkUsedVariables: false
        'unicorn/prefer-export-from': ['error', { checkUsedVariables: false }],
        'unicorn/prefer-top-level-await': 'off',
        'unicorn/prevent-abbreviations': 'off',

        // ── 注释/排版格式：交由 oxfmt 统一处理 ────────────────────────────
        'unicorn/empty-brace-spaces': 'off',
        'unicorn/no-adjacent-block-comments': 'off',
        'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
        'unicorn/single-line-block-comment-style': 'off',
        'unicorn/switch-case-braces': 'off',
        'unicorn/switch-case-break-position': 'off',
        'unicorn/template-indent': 'off',

        // ── 主观命名与成员排序：与 prevent-abbreviations 同口径收敛 ───────
        'unicorn/consistent-boolean-name': 'off',
        'unicorn/consistent-class-member-order': 'off',
        'unicorn/consistent-compound-words': 'off',
        'unicorn/name-replacements': 'off',

        // ── 控制流/微重构风格：避免为风格重写既有 Vue/K8s 业务逻辑 ───────
        // 误报 Vue VNode.children 与 Vue Router route.children（非 DOM 节点）
        'unicorn/better-dom-traversing': 'off',
        'unicorn/consistent-conditional-object-spread': 'off',
        'unicorn/max-nested-calls': 'off',
        'unicorn/no-break-in-nested-loop': 'off',
        'unicorn/no-computed-property-existence-check': 'off',
        'unicorn/no-declarations-before-early-exit': 'off',
        'unicorn/no-for-each': 'off',
        'unicorn/no-negated-condition': 'off',
        'unicorn/no-this-outside-of-class': 'off',
        'unicorn/no-top-level-assignment-in-function': 'off',
        'unicorn/no-unreadable-for-of-expression': 'off',
        // 会删除公共 composable / 回调签名的可选参数，破坏 API 契约
        'unicorn/no-unnecessary-parameters': 'off',
        'unicorn/no-useless-else': 'off',
        'unicorn/prefer-await': 'off',
        'unicorn/prefer-combined-guards': 'off',
        'unicorn/prefer-continue': 'off',
        'unicorn/prefer-default-parameters': 'off',
        'unicorn/prefer-early-return': 'off',
        'unicorn/prefer-hoisting-branch-code': 'off',
        'unicorn/prefer-includes-over-repeated-comparisons': 'off',
        // 要求 ES2025 Iterator#toArray() 运行时（项目 target=es2015）
        'unicorn/prefer-iterator-to-array': 'off',
        'unicorn/prefer-minimal-ternary': 'off',
        'unicorn/prefer-options-parameter': 'off',
        // 会把单测夹具中的连续空格字面量（如 '   '）改成 ' '.repeat(3)
        'unicorn/prefer-string-repeat': 'off',
        'unicorn/prefer-simple-condition-first': 'off',
        'unicorn/prefer-smaller-scope': 'off',
        'unicorn/prefer-ternary': 'off',
        // 改写无 u 标志正则需连带加 u 标志，避免触碰终端 ANSI / Markdown 解析正则
        'unicorn/prefer-unicode-code-point-escapes': 'off',

        // ── 会改变运行时语义或超出 es2015 构建目标的规则 ─────────────────
        // 滑块验证码逐像素切片使用 putImageData
        'unicorn/no-canvas-to-image': 'off',
        // scripts/*.mjs 导出工具函数供复用与测试
        'unicorn/no-exports-in-scripts': 'off',
        // 单测 mock window.open、logger 挂载 __KUBUDDY_LOG__ 调试句柄
        'unicorn/no-global-object-property-assignment': 'off',
        // Object.groupBy 需 ES2024 运行时（项目 target=es2015 且无 polyfill）
        'unicorn/prefer-group-by': 'off',
        // 内网集群与本地 OIDC 回调存在合法 http:// 地址
        'unicorn/prefer-https': 'off',
        // parseFloat('100m')=100 而 Number('100m')=NaN，会破坏 K8s 资源配额解析
        'unicorn/prefer-number-coercion': 'off',
        // K8s int64（如 resourceVersion）可能超出 Number.MAX_SAFE_INTEGER
        'unicorn/prefer-number-is-safe-integer': 'off',
        // 布局尺寸监听重构风险，保留现有 resize 实现
        'unicorn/prefer-observer-apis': 'off',
        // Set#union 需 ES2025 运行时
        'unicorn/prefer-set-methods': 'off',
        // 误把局部变量 scope.querySelectorAll 当作需要 :scope 的元素查询
        'unicorn/prefer-scoped-selector': 'off',
        // 与 require-array-sort-compare 联用会强制 localeCompare，破坏与原版对齐的码元字典序及跨平台测试稳定性
        'unicorn/prefer-simple-sort-comparator': 'off',
      },
    },
  ];
}
