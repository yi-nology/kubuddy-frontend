#!/usr/bin/env node
/**
 * 构建期门禁（EP 按需引入）：
 *
 * ① 模板里用到的每一个 `<el-xxx>` 都必须在 `src/adapter/element-plus.ts`
 *    的注册表里登记 —— 否则该标签会渲染成**未解析的自定义元素**
 *    （DOM 里出现字面量 <el-xxx>，生产构建又剥掉 Vue 告警 ⇒ 假绿）；
 * ② 源码不得从 `'element-plus'` **根入口** import —— 根入口会把 122 个组件
 *    全部拉回首屏（实测约 1.1MB 原始体积），按需引入就白做了。
 *    （`import type ... from 'element-plus'` 允许：编译期即擦除。）
 *
 * 退出码：0 = 通过；1 = 有未登记组件 / 根入口 import。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'apps/web-ele/src');
const REGISTRY = join(SRC, 'adapter/element-plus.ts');

/** 递归收集源码文件。 */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(vue|ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

/** 去掉注释（模板注释 / 块注释 / 行注释），避免注释里的标签名造成误判。 */
const stripComments = (t) =>
  t
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

/** `el-table-column` → `ElTableColumn` */
const tagToComponent = (tag) =>
  `El${tag
    .replace(/^el-/, '')
    .split('-')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('')}`;

// ① 注册表里的组件名
const regSrc = readFileSync(REGISTRY, 'utf8');
const mapBody = regSrc.match(
  /export const EP_COMPONENTS = \{([\s\S]*?)\n\} as const;/,
);
if (!mapBody) {
  console.error('✗ 解析不到 EP_COMPONENTS 注册表');
  process.exit(1);
}
const registered = new Set(
  mapBody[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^El[A-Za-z]+$/.test(s)),
);

// ② 扫描模板与源码（注册表自身跳过：它的注释里会提到组件名）
const used = new Map();
const rootImports = [];

for (const f of walk(SRC)) {
  if (f === REGISTRY) continue;
  const text = stripComments(readFileSync(f, 'utf8'));
  const rel = f.slice(SRC.length + 1);
  for (const m of text.matchAll(/<el-([a-z][a-z0-9-]*)/g)) {
    const name = tagToComponent(m[1]);
    if (!used.has(name)) used.set(name, rel);
  }
  for (const m of text.matchAll(
    /import\s+(type\s+)?[\w*\s{},]+from\s+'element-plus';/g,
  )) {
    if (m[1]) continue; // import type ⇒ 编译期擦除
    rootImports.push(rel);
  }
}

const missing = [...used.entries()].filter(([n]) => !registered.has(n));

console.log(
  `模板用到的 el 组件: ${used.size} 个 / 注册表: ${registered.size} 个`,
);
if (missing.length > 0) {
  console.error(
    '\n✗ 以下组件在模板里用了但**未在 adapter/element-plus.ts 登记**：',
  );
  for (const [n, at] of missing) console.error(`    ${n}  ← ${at}`);
  console.error(
    '\n  修法：在 adapter/element-plus.ts 的 EP_COMPONENTS 里补上（并 import 对应 style/css）。',
  );
}
if (rootImports.length > 0) {
  console.error(
    "\n✗ 以下文件从 'element-plus' **根入口** import（会把整库拉回首屏）：",
  );
  for (const f of [...new Set(rootImports)]) console.error(`    ${f}`);
  console.error(
    "\n  修法：改从 '#/adapter/element-plus' 引入（类型导入除外）。",
  );
}

if (missing.length === 0 && rootImports.length === 0) {
  console.log('✓ EP 注册门禁通过');
  process.exit(0);
}
process.exit(1);
