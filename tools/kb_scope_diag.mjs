#!/usr/bin/env node
/** 诊断复刻资源页是否白屏 + console 错误。 */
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
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text().slice(0, 300));
});
page.on('pageerror', (e) => errs.push('PAGEERROR: ' + String(e).slice(0, 400)));

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2500);
console.log('after login url:', page.url());

errs.length = 0;
await page.goto(BASE + '/k8s/api/pods?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(7000);
console.log('pods url:', page.url());
const dom = await page.evaluate(() => ({
  hasTree: !!document.querySelector('.el-tree'),
  treeNodes: document.querySelectorAll('.el-tree-node').length,
  treeText: (document.querySelector('.el-tree')?.innerText || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 160),
  hasTable: !!document.querySelector('.el-table, .vxe-table'),
  bodyLen: document.body.innerText.length,
  bodyHead: document.body.innerText.trim().replace(/\s+/g, ' ').slice(0, 200),
}));
console.log('dom:', JSON.stringify(dom, null, 1));
console.log('errors (' + errs.length + '):');
errs.slice(0, 8).forEach((e) => console.log(' -', e));
await browser.close();
