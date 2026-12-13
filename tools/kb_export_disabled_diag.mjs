#!/usr/bin/env node
/** 确认：导出按钮 disabled 是否因 0 行数据。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const PATHS = arg('paths', '/k8s/api/configmaps,/k8s/api/pods').split(',');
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
await page.evaluate(() =>
  document
    .querySelectorAll('.el-notification, .el-message')
    .forEach((e) => e.remove()),
);

for (const p of PATHS) {
  await page.goto(BASE + p + '?clusterId=' + CLUSTER, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  });
  await page.waitForTimeout(4500);
  await page
    .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
    .catch(() => {});
  await page.waitForTimeout(1200);
  const d = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="kb-list-export-csv"]');
    const rows = document.querySelectorAll(
      '.el-table__body tr, .vxe-body--row',
    ).length;
    const empty = !!document.querySelector(
      '.el-table__empty-text, .el-empty__description',
    );
    const emptyText = (
      document.querySelector('.el-table__empty-text, .el-empty__description')
        ?.innerText || ''
    ).trim();
    return {
      disabled: btn
        ? btn.disabled || btn.classList.contains('is-disabled')
        : null,
      btnFound: !!btn,
      rows,
      empty,
      emptyText,
    };
  });
  console.log(p, JSON.stringify(d));
}
await browser.close();
