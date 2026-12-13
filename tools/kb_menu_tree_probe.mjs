#!/usr/bin/env node
/** 探针12：两侧左侧导航 —— dump 完整层级（el-sub-menu / el-menu-item），重点比 helm 分组。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2500);

// 先展开所有侧边栏子菜单
await page.evaluate(() => {
  document
    .querySelectorAll('.el-sub-menu__title, .vben-sub-menu__content')
    .forEach((t) => t.click());
});
await page.waitForTimeout(1200);

const tree = await page.evaluate(() => {
  const out = [];
  const roots = Array.from(
    document.querySelectorAll('aside .el-menu, .vben-menu'),
  ).filter((m) => !m.parentElement.closest('aside, .vben-menu'));
  const root =
    roots[0] ||
    document.querySelector('aside .el-menu') ||
    document.querySelector('.vben-menu');
  if (!root) return out;
  const walk = (el, depth, path) => {
    for (const c of Array.from(el.children)) {
      if (c.classList && c.classList.contains('el-sub-menu')) {
        const t = (c.querySelector('.el-sub-menu__title')?.innerText || '')
          .trim()
          .split('\n')[0];
        const sub = c.querySelector(':scope > .el-menu');
        out.push({ type: 'group', depth, t, path: path + '/' + t });
        if (sub) walk(sub, depth + 1, path + '/' + t);
      } else if (c.classList && c.classList.contains('el-menu-item')) {
        const t = (c.innerText || '').trim().split('\n')[0];
        const href =
          c.getAttribute('data-testid') ||
          c.querySelector('a')?.getAttribute('href') ||
          '';
        out.push({ type: 'item', depth, t, href, path });
      } else {
        walk(c, depth, path);
      }
    }
  };
  walk(root, 0, '');
  return out;
});
console.log('== ' + SIDE + ' menu tree (' + tree.length + ' nodes)');
tree.forEach((n) =>
  console.log(
    '  '.repeat(n.depth) +
      (n.type === 'group' ? '[G] ' : '- ') +
      n.t +
      (n.href ? '  (' + n.href + ')' : ''),
  ),
);
writeFileSync(
  '/tmp/menu-tree-' + SIDE + '.json',
  JSON.stringify(tree, null, 1),
);
await browser.close();
