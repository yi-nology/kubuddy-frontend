#!/usr/bin/env node
/**
 * 离线图标门禁（**构建前**）：禁止任何走 iconify CDN 的图标字符串。
 *
 * 背景（ISSUE-072 ⑰）：
 *   iconify 运行时拿到 'lucide:house' 这类字符串时，本地没有对应 collection
 *   ⇒ 去 api.iconify.design / api.simplesvg.com 拉 JSON。
 *   KuBuddy 部署在**内网**，这一下就是：图标全空白 + 出网依赖（还泄菜单结构）。
 *   原版 Java 版用的是本地 sprite.svg（离线可用）⇒ vben 版这是功能回退。
 *
 * 判据：源码里不得出现 <collection>:<name> 形式的图标字符串；
 *   唯一例外是 'svg:kb-*'——那是本地 addIcon 注册的自有图标（离线可用）。
 *   注释里的示例不参与判定（先剥注释再扫）。
 *
 * 用法: node tools/kb_icon_offline_check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCAN_ROOTS = [
  'apps/web-ele/src',
  'packages/icons/src',
  'packages/effects',
  'packages/@core',
  'packages/utils/src',
];

const COLLECTIONS = [
  'lucide',
  'mdi',
  'ic',
  'ep',
  'fa',
  'tabler',
  'carbon',
  'ri',
  'ant-design',
  'bi',
  'ph',
  'bx',
  'material-symbols',
  'material-design-icons',
  'noto',
  'emojione',
  'twemoji',
  'simple-icons',
  'logos',
  'open-iconic',
];

const PATTERN = new RegExp(
  '[\'\\"](?:' + COLLECTIONS.join('|') + '):[a-z0-9-]+[\'\\"]',
  'g',
);

/** 剥掉 HTML 注释 / 块注释 / 行注释（行注释保护 URL 里的 //）。 */
function stripComments(src) {
  return src
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(
      /([^:'"])\/\/[^\n]*/g,
      (m, p1) => p1 + m.slice(p1.length + 2).replace(/[^\n]/g, ' '),
    );
}

const errors = [];
let scanned = 0;

function walk(dir) {
  if (!fs.existsSync(dir)) {
    return;
  }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') {
      continue;
    }
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(p);
    } else if (/\.(ts|tsx|vue)$/.test(e.name)) {
      scanned += 1;
      const src = stripComments(fs.readFileSync(p, 'utf8'));
      src.split('\n').forEach((line, i) => {
        for (const m of line.matchAll(PATTERN)) {
          errors.push(
            path.relative(ROOT, p) +
              ':' +
              (i + 1) +
              ' ⇒ ' +
              m[0] +
              '（iconify CDN ⇒ 内网图标空白）',
          );
        }
      });
    }
  }
}

for (const r of SCAN_ROOTS) {
  walk(path.join(ROOT, r));
}

console.log('离线图标门禁：扫描 ' + scanned + ' 个源文件');
if (errors.length > 0) {
  console.error('\nICON_OFFLINE_FAIL（' + errors.length + ' 条）：');
  for (const e of errors) {
    console.error('  - ' + e);
  }
  process.exit(1);
}
console.log('ICON_OFFLINE_OK（无 CDN 图标字符串）');
