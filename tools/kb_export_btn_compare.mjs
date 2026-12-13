#!/usr/bin/env node
/** 核验：原版 vs 复刻 在 namespaces 页的「导出 CSV」按钮是否存在（现网双侧）。 */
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
const P = arg('path', '/k8s/api/namespaces');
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
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2000);
await page.goto(BASE + P + '?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(5000);
for (let i = 0; i < 20; i++) {
  const ready = await page.evaluate(
    () =>
      document.querySelectorAll('.el-table__header th, .vxe-header--column')
        .length > 0 ||
      !!document.querySelector('.el-empty__description, .el-table__empty-text'),
  );
  if (ready) break;
  await page.waitForTimeout(1000);
}
const d = await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('button, .el-button'))
    .map((b) => ({
      t: (b.innerText || '').trim(),
      testid: b.getAttribute('data-testid') || '',
      disabled: b.disabled || b.classList.contains('is-disabled'),
    }))
    .filter((b) => b.t);
  const rows = document.querySelectorAll(
    '.el-table__body tr, .vxe-body--row',
  ).length;
  return {
    exportBtns: btns.filter((b) => /导出/.test(b.t + b.testid)),
    allBtnSample: btns.slice(0, 8),
    rows,
  };
});
console.log(SIDE, P, JSON.stringify(d, null, 1));
await browser.close();
