#!/usr/bin/env node
/** 探针5：两侧菜单树 —— helm 分组下是否有导出入口。 */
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
  viewport: { width: 1440, height: 900 },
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
await page.waitForTimeout(2000);

const api = await page.evaluate(async () => {
  const out = {};
  for (const p of [
    '/api/menu.kuboard.cn/v4/menus',
    '/api/menu.kubuddy.cn/v4/menus',
    '/api/auth.kuboard.cn/v4/menus',
  ]) {
    try {
      const r = await fetch(p);
      out[p] = { status: r.status, body: (await r.text()).slice(0, 200) };
    } catch (e) {
      out[p] = { err: String(e) };
    }
  }
  return out;
});
console.log('api probes', JSON.stringify(api, null, 1).slice(0, 1500));

// 直接读侧边栏 DOM 里所有菜单项文本与 href
const nav = await page.evaluate(() =>
  Array.from(
    document.querySelectorAll(
      '.el-menu-item, .el-sub-menu__title, aside a, .sidebar a',
    ),
  )
    .map((e) => ({
      t: (e.innerText || '').trim().replace(/\n+/g, ' | '),
      href:
        e.getAttribute('href') ||
        e.querySelector('a')?.getAttribute('href') ||
        '',
      visible: !!(e.offsetWidth || e.offsetHeight),
    }))
    .filter((x) => x.t),
);
console.log('nav', JSON.stringify(nav, null, 1).slice(0, 4000));
writeFileSync(
  '/tmp/menu-' + SIDE + '.json',
  JSON.stringify({ api, nav }, null, 1),
);
await browser.close();
