#!/usr/bin/env node
/** 读原版弹窗 label 的 ::after（冒号机制与格式）。 */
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
  viewport: { width: 1440, height: 950 },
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
await page.waitForTimeout(1500);
await page.goto(BASE + '/auth/users', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);
await page.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('button, .el-button')).find(
    (b) => /新增用户/.test(b.innerText || ''),
  );
  if (btn) btn.click();
});
await page.waitForTimeout(4000);

const info = await page.evaluate(() => {
  const all = Array.from(document.querySelectorAll('.el-drawer'));
  const d = all.find((x) => x.offsetWidth > 0);
  if (!d) return null;
  return Array.from(d.querySelectorAll('.el-form-item__label'))
    .slice(0, 5)
    .map((l) => {
      const cs = getComputedStyle(l, '::after');
      const lcs = getComputedStyle(l);
      return {
        text: (l.innerText || '').trim(),
        afterContent: cs.content,
        afterDisplay: cs.display,
        labelText: lcs.content,
        suffixAttr: l.getAttribute('label-suffix') || '',
        html: l.outerHTML.slice(0, 300),
      };
    });
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
