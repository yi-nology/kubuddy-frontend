#!/usr/bin/env node
/** 调试：复刻侧登录 + 侧边栏结构。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
page.on('response', async (r) => {
  if (/login/i.test(r.url())) {
    let t = '';
    try {
      t = (await r.text()).slice(0, 150);
    } catch {}
    console.log('RESP', r.status(), r.url().slice(-60), t);
  }
});
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1500);
const inputs = await page.evaluate(() =>
  Array.from(document.querySelectorAll('input')).map((i) => ({
    type: i.type,
    ph: i.placeholder,
  })),
);
console.log('inputs', JSON.stringify(inputs));
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(6000);
console.log('url after login:', page.url());
const sidebar = await page.evaluate(() => {
  const sels = [
    'aside',
    '.vben-menu',
    '.vben-sidebar',
    '.vben-layout__sider',
    '[class*=sidebar]',
    '[class*=sider]',
  ];
  const found = sels
    .map((s) => ({ sel: s, count: document.querySelectorAll(s).length }))
    .filter((x) => x.count > 0);
  const first = document.querySelector(
    'aside, .vben-layout__sider, [class*=sider]',
  );
  return { found, html: first ? first.outerHTML.slice(0, 600) : null };
});
console.log('sidebar', JSON.stringify(sidebar, null, 1));
await browser.close();
