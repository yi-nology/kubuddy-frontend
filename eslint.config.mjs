import { defineConfig } from '@kubuddy/eslint-config';

export default defineConfig([
  {
    // tools/ 是 kuboard 自建的调试/巡检脚本目录（上游 vben 无此目录）。
    // 这些脚本以 console.log 输出探针结果为本职用途，不适用应用源码的
    // unicorn/no-console 等规则 ⇒ 排除出 eslint 判定面（与 oxlint.config.ts 同理）。
    ignores: ['tools/**'],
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
    },
  },
]);
