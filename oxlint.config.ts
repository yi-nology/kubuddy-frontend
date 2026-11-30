import { oxlintConfig } from '@kubuddy/oxlint-config';

import { defineConfig } from 'oxlint';

export default defineConfig({
  ...oxlintConfig,
  // tools/ 是 kuboard 自建的调试/巡检脚本目录（上游 vben 无此目录）。
  // 这些脚本以 console.log 输出探针结果为本职用途，不适用应用源码的
  // no-console / prefer-template 等规则 ⇒ 排除出 oxlint 判定面。
  ignorePatterns: [...(oxlintConfig.ignorePatterns ?? []), 'tools/**'],
});
