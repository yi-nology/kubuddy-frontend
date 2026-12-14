import { defineConfig } from '@kubuddy/eslint-config';

export default defineConfig([
  {
    // tools/ 是 kubuddy 自建的调试/巡检脚本目录（上游 vben 无此目录）。
    // 这些脚本以 console.log 输出探针结果为本职用途，不适用应用源码的
    // unicorn/no-console 等规则 ⇒ 排除出 eslint 判定面（与 oxlint.config.ts 同理）。
    ignores: [
      // 本仓约定的 git worktree 目录（.gitignore 里有，但 flat config 的 ignores
      // 与 .gitignore 不互通）：不加会递归进去加载**别的分支检出**自带的
      // eslint.config.mjs，而那边依赖未必构建过 ⇒ 本地必报 ERR_MODULE_NOT_FOUND。
      // CI 是干净 clone 没有该目录，故此条只影响本地。
      '.worktrees/**',
      'tools/**',
      // public/ 下是 vendored 静态资源（swagger-ui 的压缩 bundle、字体、图标等），
      // 不属于源码判定面；否则 eslint 会对第三方 bundle 刷出上万条规则报错。
      'apps/web-ele/public/**',
      '**/public/**',
    ],
  },
  {
    // ★ oxfmt 与 vue/html-closing-bracket-newline **互相否定**（会永远红）：
    //   oxfmt 把多属性元素的闭合括号排到下一行，而该 vue 规则要求闭合括号前
    //   不得换行 ⇒ 两个格式化器来回覆盖：跑 oxfmt --fix 后 eslint 必红、
    //   跑 eslint --fix 后 oxfmt 必红 ⇒ 两个门禁无法同时绿。
    //   处置：以 oxfmt 为准（它是仓内实际生效的格式化器，pre-commit 里先跑它），
    //   关闭与之冲突的 vue 规则。
    rules: {
      'vue/html-closing-bracket-newline': 'off',
      // 上游 vben 的 layout-ui 以 kebab-case 对外发事件（update:sidebar-width 等），
      // 改名即破坏公共 API 与使用方；该规则对本仓的 vendored 上游组件不适用。
      'vue/custom-event-name-casing': 'off',
      // ★ 与 oxfmt 互斥：unicorn 要求嵌套三元加括号，而 oxfmt 会把这对括号**删掉**
      //   ⇒ 两个门禁无法同时绿（同 vue/html-closing-bracket-newline 的情形）。
      //   处置同上：以 oxfmt 为准，关闭该规则。
      'unicorn/no-nested-ternary': 'off',
    },
  },
]);
