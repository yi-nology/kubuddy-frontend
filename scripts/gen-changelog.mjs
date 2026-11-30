#!/usr/bin/env node
/**
 * CHANGELOG.md 自动生成。
 *
 * 真相源是 **git tag**：每个 tag 是一个版本，版本内的提交按
 * Conventional Commits 的 type 归类。未打 tag 的提交归入 [Unreleased]。
 *
 * 用法：
 *   node scripts/gen-changelog.mjs              # 写入 CHANGELOG.md
 *   node scripts/gen-changelog.mjs --check      # 只校验，不写（CI 用）
 *   node scripts/gen-changelog.mjs --release-notes v0.1.0   # 打印某版本条目
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHANGELOG = join(ROOT, 'CHANGELOG.md');

/**
 * 调 git。参数逐个加引号 —— 不加会被 shell 展开：
 * `git tag --list 'v*'` 在仓库根会被展开成 `vitest.config.ts`（实测）。
 */
const git = (...args) =>
  execSync(
    `git ${args.map((a) => `'${String(a).replaceAll("'", String.raw`'\''`)}'`).join(' ')}`,
    { cwd: ROOT, encoding: 'utf8' },
  ).trim();

const SECTION_TITLES = {
  feat: '新增',
  fix: '修复',
  perf: '性能',
  refactor: '重构',
  docs: '文档',
  test: '测试',
  build: '构建',
  ci: '持续集成',
  style: '样式',
  types: '类型',
  chore: '杂项',
  revert: '回滚',
};

/** 解析一行提交信息 → { type, scope, subject } */
function parseCommit(line) {
  const m = line.match(/^(\w+)(?:\(([^)]*)\))?!?:\s*(.*)$/);
  if (!m) return null;
  return { type: m[1].toLowerCase(), scope: m[2] ?? '', subject: m[3].trim() };
}

function commitsInRange(range) {
  let out;
  try {
    out = git('log', range, '--no-merges', '--pretty=format:%s');
  } catch {
    return [];
  }
  if (!out) return [];
  return out
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

function groupByType(subjects) {
  const groups = new Map();
  for (const raw of subjects) {
    const p = parseCommit(raw);
    if (!p) continue;
    if (!groups.has(p.type)) groups.set(p.type, []);
    groups.get(p.type).push(p);
  }
  return groups;
}

function renderSection(title, subjects) {
  const groups = groupByType(subjects);
  const lines = [];
  for (const [type, items] of groups) {
    const label = SECTION_TITLES[type] ?? type;
    // 标题与列表之间留空行：markdown 规范，且 oxfmt 会强制（留空行不一致 ⇒ 格式门禁红）
    lines.push(`### ${label}`, '');
    for (const p of items) {
      const scopePart = p.scope ? `**${p.scope}** · ` : '';
      lines.push(`- ${scopePart}${p.subject}`);
    }
    lines.push('');
  }
  if (lines.length === 0) {
    lines.push('_无界面变更_', '');
  }
  return `${`## ${title}\n\n${lines.join('\n')}`.trimEnd()}\n`;
}

function tags() {
  const out = git('tag', '--sort=-v:refname', '--list', 'v*');
  return out
    ? out
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
}

function build() {
  const list = tags();
  const sections = [];

  for (let i = 0; i < list.length; i++) {
    const tag = list[i];
    const prev = list[i + 1];
    // 最老的那个 tag 用它自己当范围（git log <tag> = 全部可达提交）；
    // 不能写 `${tag}..HEAD` —— 那样只会拿到 tag 之后的提交，等于把本次发布的内容漏掉。
    const range = prev ? `${prev}..${tag}` : tag;
    const subjects = commitsInRange(range);
    const date = (() => {
      try {
        return git('log', '-1', '--format=%cs', tag);
      } catch {
        return '';
      }
    })();
    const body = renderSection(`${tag}`, subjects);
    sections.push(date ? `${body.trimEnd()}\n\n> 发布日期：${date}\n` : body);
  }

  const header = [
    '# Changelog',
    '',
    '本文件由 `pnpm run gen:changelog` 自动生成，请勿手工编辑。版本号真相源是 git tag：发 `vX.Y.Z` tag 后重新生成。',
    '',
  ].join('\n');

  // 只写**已发布**的版本，不写 [Unreleased]。
  //
  // 为什么没有 [Unreleased]：本文件自身是要提交的，而「tag 之后的提交」永远在变
  // ⇒ 带 [Unreleased] 的话，每次提交后重新生成都会与已提交的那份不一致
  // ⇒ --check 门禁会在每次提交后变红。生成物必须是**tag 的纯函数**。
  return `${header}\n${sections.join('\n')}`;
}

/**
 * 取出某个 `## <version>` 段落。
 *
 * 用切分而不是正则：JS 正则没有 \Z 锚点（那是 Python 语法），
 * 正则版会在找不到结尾时静默截断 —— 切分法不会。
 */
export function extractSection(text, version) {
  const parts = text.split(/\n(?=## )/);
  return parts.find((part) => part.trimStart().startsWith(`## ${version}`));
}

const argv = process.argv.slice(2);
const releaseIdx = argv.indexOf('--release-notes');
if (releaseIdx !== -1) {
  const want = argv[releaseIdx + 1];
  const section = extractSection(build(), want);
  if (!section) {
    console.error(`❌ CHANGELOG 里没有 ${want} 的条目`);
    process.exit(1);
  }
  console.log(section.trimEnd());
  process.exit(0);
}

const content = build();

if (argv.includes('--check')) {
  let current;
  try {
    current = readFileSync(CHANGELOG, 'utf8');
  } catch {
    current = '';
  }
  if (current.trimEnd() !== content.trimEnd()) {
    console.error(
      '❌ CHANGELOG.md 与 git tag 不一致，请跑 pnpm run gen:changelog',
    );
    process.exit(1);
  }
  console.log('✅ CHANGELOG.md 与 git tag 一致');
  process.exit(0);
}

writeFileSync(CHANGELOG, content);
console.log(`✅ 已生成 CHANGELOG.md（${tags().length} 个版本）`);
