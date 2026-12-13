#!/usr/bin/env node
/** 截原版账号页筛选区 + 新增用户弹窗（视觉取证冒号）。 */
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

await page.goto(BASE + '/auth/users', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);
await page.evaluate(() =>
  document
    .querySelectorAll('.el-message, .el-notification, .kb-gs-guide-popper')
    .forEach((p) => p.remove()),
);
await page.waitForTimeout(300);
// 筛选区特写
const box = await page
  .locator('.el-form')
  .first()
  .boundingBox()
  .catch(() => null);
if (box)
  await page.screenshot({
    path: '/tmp/colon-filter-' + SIDE + '.png',
    clip: {
      x: Math.max(box.x - 20, 0),
      y: Math.max(box.y - 30, 0),
      width: 1400,
      height: 200,
    },
  });

// 新增用户弹窗
await page.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('button, .el-button')).find(
    (b) => /新增用户/.test(b.innerText || ''),
  );
  if (btn) btn.click();
});
await page.waitForTimeout(3000);
const dlgInfo = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer, .el-dialog');
  if (!d) return { opened: false };
  const r = d.getBoundingClientRect();
  return {
    opened: true,
    cls: d.className.slice(0, 60),
    x: Math.round(r.x),
    y: Math.round(r.y),
    w: Math.round(r.width),
    h: Math.round(r.height),
  };
});
console.log(SIDE + ' dialog:', JSON.stringify(dlgInfo));
if (dlgInfo.opened) {
  await page.screenshot({
    path: '/tmp/colon-dialog-' + SIDE + '.png',
    clip: {
      x: Math.max(dlgInfo.x - 10, 0),
      y: Math.max(dlgInfo.y - 10, 0),
      width: Math.min(dlgInfo.w + 20, 1440),
      height: Math.min(dlgInfo.h + 20, 940),
    },
  });
}
await browser.close();
