#!/usr/bin/env node
/** 双侧：/helm/marketplace/list 按钮面（核「刷新」与「详情」）。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id', '');
const P = arg('path', '/helm/marketplace/list');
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
for (let i = 0; i < 6; i++) {
  const ok = await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (ok) break;
  await page.waitForTimeout(2000);
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
}
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2000);
await page.goto(BASE + P + (CLUSTER ? '?clusterId=' + CLUSTER : ''), {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(6000);

const d = await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('button, .el-button'))
    .map((b) => ({
      t: (b.innerText || '').trim().replace(/\n+/g, ''),
      testid: b.getAttribute('data-testid') || '',
      visible: !!(b.offsetWidth || b.offsetHeight),
    }))
    .filter((b) => b.visible && b.t);
  const inMarket = document.querySelector('.helm-marketplace, [class*=market]');
  return {
    all: btns.slice(0, 14),
    marketBtns: inMarket
      ? Array.from(inMarket.querySelectorAll('button, .el-button'))
          .map((b) => (b.innerText || '').trim())
          .filter(Boolean)
          .slice(0, 10)
      : null,
  };
});
console.log(JSON.stringify(d, null, 1));
await browser.close();
