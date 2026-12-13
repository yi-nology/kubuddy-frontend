#!/usr/bin/env node
/** 直采两侧 .operation（筛选区）的 innerText —— 绕开 label 选择器差异。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const WIDTH = Number(arg('width', '1024'));
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: WIDTH, height: 900 },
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
await page.goto(BASE + '/helm/releases/list?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4000);

const d = await page.evaluate(() => {
  const op =
    document.querySelector('.operation') ||
    document.querySelector('.search-card') ||
    document.querySelector('form');
  if (!op) return null;
  const items = Array.from(op.querySelectorAll('.el-form-item')).map((fi) => ({
    label: (
      fi.querySelector('.el-form-item__label, label')?.innerText || ''
    ).trim(),
    text: (fi.innerText || '').trim().replace(/\n+/g, '|').slice(0, 60),
    visible: !!(fi.offsetWidth || fi.offsetHeight),
  }));
  return {
    cls: op.className,
    text: (op.innerText || '').trim().replace(/\n+/g, '|'),
    items,
  };
});
console.log(SIDE + '@' + WIDTH, JSON.stringify(d, null, 1));
await browser.close();
