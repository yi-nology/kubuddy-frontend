#!/usr/bin/env node
/**
 * 菜单图标注册门禁（**构建前**）：三方对账，缺一即红。
 *
 * 背景（ISSUE-072 ⑰）：
 *   KuBuddy 菜单图标是「后端菜单 YAML 的 svgicon」⇒「前端白名单」⇒「实际打包的 svg 文件」
 *   三段链路。任何一段对不齐，症状都是**菜单图标空白**——而空白图标不影响页面可达性，
 *   325 页路由探针照样绿 ⇒ 这类假绿必须由静态门禁挡住。
 *
 * 判据：
 *   1) 后端菜单 YAML 里出现的每个 svgicon，必须在前端白名单里
 *      （否则 resolveMenuIcon 会回落成 lucide:square ⇒ 图标被换掉）；
 *   2) 前端白名单 == 实际打包进产物的 kb-*.svg 文件集合
 *      （白名单多 ⇒ 图标空白；文件多 ⇒ 白下载死重量）；
 *   3) icons-unused/ 备查目录不得与打包目录有交集（防重复打包）。
 *
 * 用法: node tools/kb_icon_registry_check.mjs
 *   环境变量: KB_GO_DIR（后端仓根，默认自动找 ../kubuddy-service 或 ../kubuddy）
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * 后端仓根。
 *
 * 拆仓后菜单 YAML 在 **kubuddy-service**（pkg/resources/menu），
 * 而 kubuddy 只是部署清单仓 ⇒ 默认值必须优先 service，再回退旧布局，
 * 否则本门禁在本地永远报「找不到后端菜单目录」。
 */
function resolveGoDir() {
  if (process.env.KB_GO_DIR) return process.env.KB_GO_DIR;
  const candidates = [
    path.resolve(ROOT, '../kubuddy-service'),
    path.resolve(ROOT, '../kubuddy'),
  ];
  return (
    candidates.find((dir) =>
      fs.existsSync(path.join(dir, 'pkg/resources/menu')),
    ) ?? candidates.at(-1)
  );
}

const GO_DIR = resolveGoDir();
const MENU_DIR = path.join(GO_DIR, 'pkg/resources/menu');
const ICONS_DIR = path.join(ROOT, 'packages/icons/src/svg/icons');
const UNUSED_DIR = path.join(ROOT, 'packages/icons/src/svg/icons-unused');
const MENU_ADAPTER = path.join(ROOT, 'apps/web-ele/src/router/menu-adapter.ts');

const errors = [];
const fail = (msg) => errors.push(msg);

// ---------- 1) 后端菜单 YAML 的 svgicon 集合 ----------
let backend = new Set();
if (!fs.existsSync(MENU_DIR)) {
  fail(`找不到后端菜单目录：${MENU_DIR}（用 KB_GO_DIR 指定后端仓根）`);
} else {
  for (const f of fs.readdirSync(MENU_DIR).filter((f) => f.endsWith('.yaml'))) {
    const src = fs.readFileSync(path.join(MENU_DIR, f), 'utf8');
    for (const m of src.matchAll(/^\s*svgicon:\s*(\S+)\s*$/gm)) {
      backend.add(m[1]);
    }
  }
}

// ---------- 2) 前端白名单 ----------
let allow = new Set();
if (!fs.existsSync(MENU_ADAPTER)) {
  fail(`找不到前端菜单适配器：${MENU_ADAPTER}`);
} else {
  const src = fs.readFileSync(MENU_ADAPTER, 'utf8');
  const block = src.match(/KB_SVG_ICONS\s*=\s*new Set\(\[([\s\S]*?)\]\)/);
  if (!block) {
    fail('menu-adapter.ts 里解析不到 KB_SVG_ICONS 白名单');
  } else {
    for (const m of block[1].matchAll(/'([^']+)'/g)) {
      allow.add(m[1]);
    }
  }
}

// ---------- 3) 实际打包的 kb-*.svg ----------
const packaged = new Set();
if (!fs.existsSync(ICONS_DIR)) {
  fail(`找不到图标目录：${ICONS_DIR}`);
} else {
  for (const f of fs
    .readdirSync(ICONS_DIR)
    .filter((f) => f.startsWith('kb-') && f.endsWith('.svg'))) {
    packaged.add(f.slice(3, -4));
  }
}

// ---------- 4) 备查目录 ----------
const unused = new Set();
if (fs.existsSync(UNUSED_DIR)) {
  for (const f of fs
    .readdirSync(UNUSED_DIR)
    .filter((f) => f.startsWith('kb-') && f.endsWith('.svg'))) {
    unused.add(f.slice(3, -4));
  }
}

// ---------- 对账 ----------
for (const name of backend) {
  if (!allow.has(name)) {
    fail(
      `后端菜单用到 svgicon '${name}'，但前端白名单里没有 ⇒ 菜单图标会被回落成 lucide:square`,
    );
  }
  if (!packaged.has(name)) {
    fail(
      `后端菜单用到 svgicon '${name}'，但产物里没有 kb-${name}.svg ⇒ 菜单图标空白`,
    );
  }
}
for (const name of allow) {
  if (!packaged.has(name)) {
    fail(
      `前端白名单含 '${name}'，但没有对应的 kb-${name}.svg（白名单多 ⇒ 图标空白）`,
    );
  }
  if (backend.size > 0 && !backend.has(name)) {
    fail(`前端白名单含 '${name}'，后端菜单从未引用（白名单多 ⇒ 白下载死重量）`);
  }
}
for (const name of unused) {
  if (packaged.has(name)) {
    fail(`kb-${name}.svg 同时存在于 icons/ 与 icons-unused/ ⇒ 重复打包`);
  }
}

// ---------- 体积口径 ----------
let unusedBytes = 0;
if (fs.existsSync(UNUSED_DIR)) {
  for (const f of fs.readdirSync(UNUSED_DIR)) {
    unusedBytes += fs.statSync(path.join(UNUSED_DIR, f)).size;
  }
}

console.log('菜单图标三方对账');
console.log(`  后端菜单 YAML svgicon : ${backend.size}`);
console.log(`  前端白名单            : ${allow.size}`);
console.log(`  实际打包 kb-*.svg     : ${packaged.size}`);
console.log(
  `  备查（未打包）        : ${unused.size} 个 / ${(unusedBytes / 1024).toFixed(1)} KB`,
);

if (errors.length > 0) {
  console.error(`\nICON_REGISTRY_FAIL（${errors.length} 条）：`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('ICON_REGISTRY_OK');
