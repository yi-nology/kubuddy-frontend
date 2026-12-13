#!/usr/bin/env node
/** 验证原版冒号：① 筛选区标签 ② 新增用户弹窗标签（族0 结论核对）。 */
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

// ① 账号页筛选区标签
await page.goto(BASE + '/auth/users', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);
const filterLabels = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('.el-form-item__label').forEach((l) => {
    const t = (l.innerText || '').trim();
    if (t && out.length < 8)
      out.push({
        t,
        colon: !!l.querySelector('.kb-colon'),
        colonAfter: getComputedStyle(l, '::after').content,
      });
  });
  return out;
});
console.log(SIDE + ' 筛选区标签:', JSON.stringify(filterLabels));

// ② 点「新增用户」，dump 弹窗标签
const clicked = await page.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('button, .el-button')).find(
    (b) => /新增用户/.test(b.innerText || ''),
  );
  if (!btn) return 'no btn';
  btn.click();
  return 'clicked';
});
console.log('click 新增用户:', clicked);
await page.waitForTimeout(2500);
const dialogLabels = await page.evaluate(() => {
  const dlg = document.querySelector('.el-drawer, .el-dialog');
  if (!dlg) return null;
  return Array.from(dlg.querySelectorAll('.el-form-item__label'))
    .slice(0, 8)
    .map((l) => ({
      t: (l.innerText || '').trim(),
      colon: !!l.querySelector('.kb-colon'),
      colonAfter: getComputedStyle(l, '::after').content,
    }));
});
console.log(SIDE + ' 弹窗标签:', JSON.stringify(dialogLabels));
await browser.close();
