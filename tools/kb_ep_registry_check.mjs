#!/usr/bin/env node
/**
 * 构建期门禁（EP 按需引入）：四条判据，任一不满足即 rc=1。
 *
 * ① 模板里用到的每一个 `<el-xxx>` / `<ElXxx>` 都必须在
 *    `src/adapter/element-plus.ts` 的注册表里登记 —— 否则该标签会渲染成
 *    **未解析的自定义元素**（DOM 里出现字面量 <el-xxx>，生产构建又剥掉
 *    Vue 告警 ⇒ 假绿）；
 * ② 每个**已登记**的组件都必须有对应的 `<dir>/style/css` 引入 ——
 *    EP 的样式是**按组件目录**拆的：`form/style/css` 只带 `el-form.css`，
 *    `el-form-item.css` 在**另一个模块** `form-item/style/css` 里。
 *    少引一个，整份子组件样式就静默丢失（历史真事故：`ElFormItem` 登记了
 *    却只引了 `form/style/css` ⇒ 全站表单行距、label 盒模型全错）；
 * ③ 源码不得从 `'element-plus'` **根入口** import —— 根入口会把 122 个组件
 *    全部拉回首屏（实测约 1.1MB 原始体积），按需引入就白做了。
 *    （`import type ... from 'element-plus'` 允许：编译期即擦除；
 *    多行 import 同样要拦 —— 早先的单行正则漏掉了这种写法。）
 *
 * 退出码：0 = 通过；1 = 有违规。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'apps/web-ele/src');
const REGISTRY = join(SRC, 'adapter/element-plus.ts');
const EP_COMPONENTS_DIR = join(
  ROOT,
  'apps/web-ele/node_modules/element-plus/es/components',
);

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

/** 取出 SFC 的 <template> 块（含内部插槽 template），用于标签扫描。 */
const extractTemplate = (text) => {
  const start = text.indexOf('<template');
  const end = text.lastIndexOf('</template>');
  if (start < 0 || end < 0) return '';
  return text.slice(start, end + '</template>'.length);
};

/** `ElTableColumn` → `table-column` */
const componentToDir = (name) =>
  name
    .slice(2)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();

/** 解析注册表（EP_COMPONENTS 的键集合 = 已注册组件）。 */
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

// ① 扫描模板与源码（注册表自身跳过：它的注释里会提到组件名）
const used = new Map();
const rootImports = [];

for (const f of walk(SRC)) {
  if (f === REGISTRY) continue;
  const text = stripComments(readFileSync(f, 'utf8'));
  const rel = f.slice(SRC.length + 1);
  // 标签只扫 .vue 的模板：.ts 里出现 "<ElTimePicker>" 的只可能是字符串/类型注释，
  // 一并当标签算会误报（变异测试 M5 覆盖这一点）。
  if (f.endsWith('.vue')) {
    // 只扫 <template> 块：<script setup> 里的字符串（如 `const s = '<ElTimePicker>'`）
    // 不是标签，整文件扫会误报（变异测试 M7 覆盖）。
    const tpl = extractTemplate(text);
    // kebab-case 标签
    for (const m of tpl.matchAll(/<el-([a-z][a-z0-9-]*)/g)) {
      const name = tagToComponent(m[1]);
      if (!used.has(name)) used.set(name, rel);
    }
    // PascalCase 标签（<ElCollapse> 这种：早先只扫 kebab，整类漏检）
    for (const m of tpl.matchAll(/<(El[A-Z][A-Za-z0-9]*)/g)) {
      if (!used.has(m[1])) used.set(m[1], rel);
    }
  }
  // 根入口 import：先摘掉副作用 import，再允许跨行匹配（早先单行正则漏掉多行写法）
  const noSideEffect = text.replace(/^import\s+['"][^'"]+['"];?$/gm, '');
  for (const m of noSideEffect.matchAll(
    /import\s+([\s\S]*?)\s+from\s+['"]element-plus['"]/g,
  )) {
    if (/^type\s/.test(m[1].trim())) continue; // import type ⇒ 编译期擦除
    rootImports.push(rel);
  }
  for (const m of noSideEffect.matchAll(
    /export\s+([\s\S]*?)\s+from\s+['"]element-plus['"]/g,
  )) {
    if (/^type\s/.test(m[1].trim())) continue;
    rootImports.push(rel);
  }
}

const missing = [...used.entries()].filter(([n]) => !registered.has(n));

// ② 样式引入覆盖：每个已登记组件都要有 <dir>/style/css
const styleMissing = [];
const noStyleDir = [];
for (const name of registered) {
  const dir = componentToDir(name);
  const styleEntry = join(EP_COMPONENTS_DIR, dir, 'style', 'css.mjs');
  if (!existsSync(styleEntry)) {
    noStyleDir.push(name);
    continue;
  }
  if (!regSrc.includes(`element-plus/es/components/${dir}/style/css'`)) {
    styleMissing.push(`${name} → ${dir}/style/css`);
  }
}

console.log(
  `模板用到的 el 组件: ${used.size} 个 / 注册表: ${registered.size} 个`,
);

let bad = false;

if (missing.length > 0) {
  bad = true;
  console.error(
    '\n✗ 以下组件在模板里用了但**未在 adapter/element-plus.ts 登记**：',
  );
  for (const [n, at] of missing) console.error(`    ${n}  ← ${at}`);
  console.error(
    '\n  修法：在 adapter/element-plus.ts 的 EP_COMPONENTS 里补上（并 import 对应 style/css）。',
  );
}

if (noStyleDir.length > 0) {
  bad = true;
  console.error(
    '\n✗ 以下已登记组件在 element-plus 里找不到 style/css 模块（名字写错了？）：',
  );
  for (const n of noStyleDir) console.error(`    ${n}`);
}

if (styleMissing.length > 0) {
  bad = true;
  console.error(
    '\n✗ 以下已登记组件**没有引入自己的 style/css**（子组件样式会静默丢失）：',
  );
  for (const s of styleMissing) console.error(`    ${s}`);
  console.error(
    "\n  修法：在 adapter/element-plus.ts 的样式引入清单里补 import 'element-plus/es/components/<dir>/style/css'。",
  );
}

if (rootImports.length > 0) {
  bad = true;
  console.error(
    "\n✗ 以下文件从 'element-plus' **根入口** import（会把整库拉回首屏）：",
  );
  for (const f of [...new Set(rootImports)]) console.error(`    ${f}`);
  console.error(
    "\n  修法：改从 '#/adapter/element-plus' 引入（类型导入除外）。",
  );
}

if (bad) process.exit(1);
console.log('✓ EP 注册门禁通过（登记 / 样式 / 根入口 全部合规）');
process.exit(0);
