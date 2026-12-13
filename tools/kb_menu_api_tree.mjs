#!/usr/bin/env node
/** 探针14：拦截页面自身发出的 login-menu 响应 ⇒ 两侧菜单树（自动带 token）。 */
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

let menuJson = null;
page.on('response', async (r) => {
  if (/login-menu/.test(r.url())) {
    try {
      menuJson = await r.json();
    } catch {}
  }
});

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
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(3000);

if (!menuJson) {
  console.log(SIDE + ': NO login-menu response captured');
  await browser.close();
  process.exit(1);
}

const menus = menuJson?.data?.menus || menuJson?.data || [];
const flat = [];
const walk = (nodes, depth) => {
  for (const n of nodes || []) {
    const t = n?.meta?.title ?? n?.name ?? '';
    flat.push({ depth, t, path: n?.path ?? '', component: n?.component || '' });
    if (n?.children) walk(n.children, depth + 1);
  }
};
walk(menus, 0);
console.log('== ' + SIDE + ' nodes=' + flat.length);
flat
  .filter(
    (n) =>
      /应用管理|Helm|helm|导出|导入|常用操作|Release|市场/i.test(
        n.t + n.path,
      ) || n.depth === 0,
  )
  .forEach((n) =>
    console.log(
      '  '.repeat(n.depth) +
        '- ' +
        n.t +
        '  [' +
        n.path +
        ']  comp=' +
        n.component,
    ),
  );
writeFileSync(
  '/tmp/menu-api-' + SIDE + '.json',
  JSON.stringify({ flat }, null, 1),
);
await browser.close();
