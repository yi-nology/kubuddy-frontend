export default {
  extends: ['stylelint-config-standard', 'stylelint-config-recess-order'],
  ignoreFiles: [
    '**/*.js',
    '**/*.jsx',
    '**/*.tsx',
    '**/*.ts',
    '**/*.json',
    '**/*.md',
  ],
  overrides: [
    {
      customSyntax: 'postcss-html',
      files: ['*.(html|vue)', '**/*.(html|vue)'],
      rules: {
        'selector-pseudo-class-no-unknown': [
          true,
          {
            ignorePseudoClasses: ['global', 'deep'],
          },
        ],
        'selector-pseudo-element-no-unknown': [
          true,
          {
            ignorePseudoElements: ['v-deep', 'v-global', 'v-slotted'],
          },
        ],
      },
    },
    {
      customSyntax: 'postcss-scss',
      extends: [
        'stylelint-config-recommended-scss',
        // stylelint 18 改用 import-meta-resolve 解析 extends，不再按 CJS 规则
        // 补目录下的 index.js ⇒ 必须写全路径，否则报 "Could not find …/scss"。
        'stylelint-config-recommended-vue/scss/index.js',
      ],
      files: ['*.scss', '**/*.scss'],
      rules: {
        // at-rule-prelude-no-invalid 用 css-tree 校验 prelude ⇒ 不认 SCSS 的
        // `@mixin b($block)` / `@mixin e($name)` 语法（SCSS 变量不是 CSS 值）。
        // 该规则只在 scss 语法下失真，css/vue 侧的 @apply 豁免见上方 rules 段。
        'at-rule-prelude-no-invalid': null,
      },
    },
  ],
  plugins: ['stylelint-order', '@stylistic/stylelint-plugin', 'stylelint-scss'],
  rules: {
    // stylelint 18 新增：用 css-tree 校验 at-rule 的 prelude 语法。
    // `@apply` 的 prelude 是 **Tailwind 工具类**（bg-primary / size-4 / z-1031…），
    // 不是 CSS 语法 ⇒ css-tree 必然判非法（103 处里 101 处是它）。
    // 同款豁免已存在于下方 at-rule-no-unknown 的 ignoreAtRules 列表里。
    'at-rule-prelude-no-invalid': [
      true,
      {
        ignoreAtRules: ['apply'],
      },
    ],
    'at-rule-no-deprecated': null,
    'at-rule-no-unknown': [
      true,
      {
        ignoreAtRules: [
          'extends',
          'ignores',
          'include',
          'mixin',
          'if',
          'else',
          'media',
          'for',
          'at-root',
          'tailwind',
          'apply',
          'variants',
          'responsive',
          'screen',
          'function',
          'each',
          'use',
          'forward',
          'return',
          'reference',
          'plugin',
          'source',
          'theme',
          'utility',
          'custom-variant',
        ],
      },
    ],
    // accent-color 的值走 var(--primary)，而 --primary 存的是 **oklch 三元组**
    // （"217 43% 39%"）⇒ css-tree 无法把自定义属性解析成具体颜色，判为未知值。
    // 同一模式在 design-tokens/default.css 里是刻意写法（主色 token 直接复用）。
    'declaration-property-value-no-unknown': [
      true,
      {
        // ignoreProperties 是「属性名 ⇒ 值模式」的映射（两者都要匹配才豁免）。
        // accent-color 的值走 var(--primary)，而 --primary 存的是 **oklch 三元组**
        // （"217 43% 39%"）⇒ css-tree 无法把自定义属性解析成具体颜色，判为未知值。
        // 同一模式在 design-tokens/default.css 里是刻意写法（主色 token 直接复用）。
        ignoreProperties: {
          'accent-color': ['var(--primary)'],
        },
      },
    ],
    'font-family-no-missing-generic-family-keyword': null,
    'function-no-unknown': null,
    'import-notation': null,
    'media-feature-range-notation': null,
    'named-grid-areas-no-invalid': null,
    'nesting-selector-no-missing-scoping-root': null,
    'no-descending-specificity': null,
    'no-empty-source': null,
    'order/order': [
      [
        'dollar-variables',
        'custom-properties',
        'at-rules',
        'declarations',
        {
          name: 'supports',
          type: 'at-rule',
        },
        {
          name: 'media',
          type: 'at-rule',
        },
        {
          name: 'include',
          type: 'at-rule',
        },
        'rules',
      ],
      { severity: 'error' },
    ],
    'rule-empty-line-before': [
      'always',
      {
        ignore: ['after-comment', 'first-nested'],
      },
    ],
    'scss/at-rule-no-unknown': [
      true,
      {
        ignoreAtRules: [
          'extends',
          'ignores',
          'include',
          'mixin',
          'if',
          'else',
          'media',
          'for',
          'at-root',
          'tailwind',
          'apply',
          'variants',
          'responsive',
          'screen',
          'function',
          'each',
          'use',
          'forward',
          'return',
          'reference',
          'plugin',
          'source',
          'theme',
          'utility',
          'custom-variant',
        ],
      },
    ],
    'scss/operator-no-newline-after': null,
    'selector-class-pattern':
      '^-?(?:(?:o|c|u|t|s|is|has|_|js|qa)-)?[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*(?:__[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*)?(?:--[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*)?(?:[.+])?$',

    'selector-not-notation': null,
  },
};
