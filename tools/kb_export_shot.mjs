#!/usr/bin/env node
/** 截原版/复刻 /cluster/export 表单区 + dump label 文本。 */
import { chromium } from 'playwright';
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
await page.goto(BASE + '/cluster/export', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4000);
await page.evaluate(() =>
  document
    .querySelectorAll('.el-message, .el-notification, .kb-gs-guide-popper')
    .forEach((p) => p.remove()),
);
await page.waitForTimeout(300);
const labels = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.el-form-item__label'))
    .map((l) => (l.innerText || '').trim())
    .filter(Boolean),
);
console.log(SIDE + ' export labels:', JSON.stringify(labels));
await page.screenshot({
  path: '/tmp/export-page-' + SIDE + '.png',
  fullPage: false,
});
await browser.close();
