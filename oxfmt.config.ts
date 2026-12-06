import { defineConfig } from '@kubuddy/oxfmt-config';

export default defineConfig({
  ignorePatterns: [
    'dist',
    'dev-dist',
    '.local',
    '.claude',
    '.agent',
    '.agents',
    '.codex',
    '.output.js',
    'node_modules',
    '.nvmrc',
    'coverage',
    'CODEOWNERS',
    '.nitro',
    '.output',
    '**/*.svg',
    '**/*.sh',
    'public',
    '.npmrc',
    '*-lock.yaml',
    'skills-lock.json',
    // CHANGELOG.md 由 scripts/gen-changelog.mjs 生成（真相源是 git tag），
    // 它的内容形态与 oxfmt 的 markdown 排版不一致 ⇒ 排除，
    // 由 CI 的「CHANGELOG is in sync with tags」门禁单独负责。
    'CHANGELOG.md',
  ],
});
