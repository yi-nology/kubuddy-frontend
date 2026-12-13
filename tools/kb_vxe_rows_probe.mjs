#!/usr/bin/env node
/** 复刻侧：探 vxe-grid 取当前页数据的可用 API。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const P = arg('path', '/k8s/api/configmaps');
const QUERY = arg('query', '');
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
await page.goto(
  BASE + P + '?clusterId=' + CLUSTER + (QUERY ? '&' + QUERY : ''),
  { waitUntil: 'domcontentloaded', timeout: 120000 },
);
await page.waitForTimeout(7000);

const d = await page.evaluate(() => {
  // 页面里暴露的 grid 实例（vben adapter 常挂在 __vue 或 DOM 上）—— 换个思路：直接从 DOM 表格读表头与行数
  const heads = Array.from(document.querySelectorAll('.vxe-header--column'))
    .map((c) => (c.innerText || '').trim())
    .filter(Boolean);
  const bodyRows = document.querySelectorAll('.vxe-body--row').length;
  const elRows = document.querySelectorAll('.el-table__body tr').length;
  const btn = document.querySelector('[data-testid="kb-list-export-csv"]');
  return {
    heads,
    bodyRows,
    elRows,
    exportDisabled: btn
      ? btn.disabled || btn.classList.contains('is-disabled')
      : null,
    gridClasses: Array.from(
      document.querySelectorAll('[class*=vxe-table], [class*=vxe-grid]'),
    )
      .slice(0, 3)
      .map((e) => (e.className || '').toString().slice(0, 60)),
  };
});
console.log(JSON.stringify(d, null, 1));
await browser.close();
