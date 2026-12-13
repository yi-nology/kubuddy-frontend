#!/usr/bin/env node
/** 探针9：原版 helm 列表页 —— 多视口宽度下「展开」钮出现与否 + 3 枚圆钮行为 + 列设置抽屉逐字。 */
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const WIDTHS = arg('widths', '1920,1440,1200,900').split(',').map(Number);
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
for (const W of WIDTHS) {
  const ctx = await browser.newContext({
    viewport: { width: W, height: 900 },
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
  await page.waitForTimeout(1000);
  await page
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill(USER);
  await page.locator('input[type="password"]').first().fill(PASS);
  await page.locator('button:has-text("登录")').first().click();
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
    .catch(() => {});
  await page.waitForTimeout(1200);
  await page.goto(BASE + '/helm/releases/list?clusterId=' + CLUSTER, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  });
  await page.waitForTimeout(3500);
  const d = await page.evaluate(() => {
    const searchArea =
      document.querySelector('.operation') ||
      document.querySelector('.search-card, .table-search, form');
    const ops = Array.from(
      document.querySelectorAll('.operation button, .operation a'),
    ).map((b) => ({ t: (b.innerText || '').trim(), cls: b.className }));
    const searchLabels = Array.from(
      document.querySelectorAll(
        '.operation .el-form-item__label, .operation label',
      ),
    ).map((l) => (l.innerText || '').trim());
    const hdr = document.querySelector('.header-button-ri');
    const circles = hdr
      ? Array.from(hdr.querySelectorAll('button')).map((b) => {
          const p = b.querySelector('svg path');
          return {
            testid: b.getAttribute('data-testid') || '',
            d: p ? p.getAttribute('d').slice(0, 30) : '',
          };
        })
      : [];
    return {
      ops,
      searchLabels,
      circles,
      searchAreaCls: searchArea ? searchArea.className : '',
    };
  });
  console.log('W=' + W, JSON.stringify(d));
  await ctx.close();
}
await browser.close();
