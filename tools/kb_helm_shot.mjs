#!/usr/bin/env node
/** 截两侧 helm 列表页整页图（1440），供视觉比对。 */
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
const WIDTH = Number(arg('width', '1440'));
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: WIDTH, height: 950 },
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
await page.waitForTimeout(4500);
// 关掉引导气泡/通知
await page.evaluate(() => {
  document
    .querySelectorAll('.kb-gs-guide-popper, .el-popper')
    .forEach((p) => p.remove());
  document
    .querySelectorAll('.el-message, .el-notification')
    .forEach((p) => p.remove());
});
await page.waitForTimeout(500);
await page.screenshot({
  path: '/tmp/helm-page-' + SIDE + '-' + WIDTH + '.png',
  fullPage: false,
});
// 也截筛选区特写
const card = await page
  .locator('.search-card, form.el-form')
  .first()
  .boundingBox()
  .catch(() => null);
if (card)
  await page.screenshot({
    path: '/tmp/helm-filter-' + SIDE + '-' + WIDTH + '.png',
    clip: { x: 0, y: Math.max(card.y - 60, 0), width: WIDTH, height: 220 },
  });
console.log(SIDE + '@' + WIDTH + ' captured');
await browser.close();
