#!/usr/bin/env node
/**
 * 从 CHANGELOG.md 抽出某个版本的条目，写入 release-notes.md，
 * 供 GitHub Release 的 body_path 使用。
 *
 * 用法：node scripts/release-notes.mjs v0.1.0
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];

if (!version) {
  console.error('用法：node scripts/release-notes.mjs <version>');
  process.exit(2);
}

const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');

// 用切分而不是正则：JS 正则没有 \Z 锚点（那是 Python 语法）。
const section = changelog
  .split(/\n(?=## )/)
  .find((part) => part.trimStart().startsWith(`## ${version}`));

if (!section) {
  console.error(`❌ CHANGELOG.md 里没有 ${version} 的条目`);
  process.exit(1);
}

writeFileSync(join(ROOT, 'release-notes.md'), `${section.trimEnd()}\n`);
console.log(`✅ release-notes.md 已生成（${version}）`);
