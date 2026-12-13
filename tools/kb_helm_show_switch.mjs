#!/usr/bin/env node
/** 探针17：原版 —— 抽屉里打开「集群」（搜索项）的显示开关，表格列如何变化；再关回去。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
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

const getCols = () =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('.el-table__header th'))
      .map((th) => (th.innerText || '').trim())
      .filter(Boolean),
  );
console.log('cols:', JSON.stringify(await getCols()));

await page
  .locator('.header-button-ri > button')
  .nth(1)
  .click({ timeout: 15000 });
await page.waitForTimeout(1800);

// 打开「集群」显示开关
const r1 = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  const trs = Array.from(d.querySelectorAll('.el-table__body tbody tr'));
  const t = trs.find(
    (tr) => (tr.querySelector('td')?.innerText || '').trim() === '集群',
  );
  if (!t) return 'no row';
  t.querySelectorAll('.el-switch')[0].click();
  return 'clicked';
});
console.log('toggle 集群 show:', r1);
await page.waitForTimeout(1500);
console.log('cols after 集群 show ON:', JSON.stringify(await getCols()));

// 关掉「集群」显示开关，恢复
const r2 = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  const trs = Array.from(d.querySelectorAll('.el-table__body tbody tr'));
  const t = trs.find(
    (tr) => (tr.querySelector('td')?.innerText || '').trim() === '集群',
  );
  t.querySelectorAll('.el-switch')[0].click();
  return 'clicked';
});
console.log('toggle 集群 show off:', r2);
await page.waitForTimeout(1200);
console.log('cols restored:', JSON.stringify(await getCols()));

// 抽屉开关后筛选区是否变化（集群搜索项是否消失）
const filters = await page.evaluate(() =>
  Array.from(
    document.querySelectorAll(
      '.operation .el-form-item__label, .operation label',
    ),
  ).map((l) => (l.innerText || '').trim()),
);
console.log('filter labels:', JSON.stringify(filters));
await browser.close();
