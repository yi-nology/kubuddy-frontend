#!/usr/bin/env node
/** 探针16：原版 —— 列设置「显示」开关是否真的控制表格列显隐 + 排序开关是否可开。 */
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

const colsBefore = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.el-table__header th'))
    .map((th) => (th.innerText || '').trim())
    .filter(Boolean),
);
console.log('cols before:', JSON.stringify(colsBefore));

// 打开抽屉，关掉「名称」的显示开关
await page
  .locator('.header-button-ri > button')
  .nth(1)
  .click({ timeout: 15000 });
await page.waitForTimeout(1800);
const toggled = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  if (!d) return 'no drawer';
  const trs = Array.from(d.querySelectorAll('.el-table__body tbody tr'));
  const target = trs.find(
    (tr) => (tr.querySelector('td')?.innerText || '').trim() === '名称',
  );
  if (!target) return 'no 名称 row';
  const sw = target.querySelectorAll('.el-switch')[0];
  sw.click();
  return 'clicked 名称 show switch';
});
console.log(toggled);
await page.waitForTimeout(1500);
const colsAfter = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.el-table__header th'))
    .map((th) => (th.innerText || '').trim())
    .filter(Boolean),
);
console.log('cols after hiding 名称:', JSON.stringify(colsAfter));

// 开一个排序开关，看是否触发请求/图标
const reqs = [];
page.on('request', (r) => {
  if (/\/api\/helm/.test(r.url()))
    reqs.push(r.url().slice(r.url().indexOf('/api/helm')));
});
const sortToggled = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  const trs = Array.from(d.querySelectorAll('.el-table__body tbody tr'));
  const target = trs.find(
    (tr) => (tr.querySelector('td')?.innerText || '').trim() === '修订号',
  );
  if (!target) return 'no 修订号 row';
  const sw = target.querySelectorAll('.el-switch')[1];
  sw.click();
  return (
    'clicked 修订号 sort switch, disabled=' +
    sw.classList.contains('is-disabled')
  );
});
console.log(sortToggled);
await page.waitForTimeout(2000);
console.log('requests after sort toggle:', JSON.stringify(reqs));
const headerAfter = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.el-table__header th')).map((th) => ({
    t: (th.innerText || '').trim(),
    cls: th.className,
  })),
);
console.log('header:', JSON.stringify(headerAfter));
await browser.close();
