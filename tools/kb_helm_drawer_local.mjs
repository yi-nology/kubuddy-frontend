#!/usr/bin/env node
/** 探针15：本机原版 helm 列表页 —— 列设置抽屉完整行 + 每行开关状态 + 表头三钮行为。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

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

// 打开列设置（第 2 枚圆钮）
await page
  .locator('.header-button-ri > button')
  .nth(1)
  .click({ timeout: 15000 });
await page.waitForTimeout(2000);

const rows = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  if (!d) return null;
  return Array.from(d.querySelectorAll('.el-table__body tbody tr')).map(
    (tr) => {
      const tds = Array.from(tr.querySelectorAll('td'));
      const sw = tds.slice(1).map((td) => {
        const s = td.querySelector('.el-switch');
        if (!s) return null;
        return {
          on: s.classList.contains('is-checked'),
          disabled: s.classList.contains('is-disabled'),
        };
      });
      return {
        label: (tds[0]?.innerText || '').trim(),
        show: sw[0] || null,
        sort: sw[1] || null,
      };
    },
  );
});
console.log('DRAWER rows (' + (rows ? rows.length : 'null') + '):');
console.log(JSON.stringify(rows, null, 1));
writeFileSync(
  '/tmp/helm-drawer-local-orig.json',
  JSON.stringify(rows, null, 1),
);

// 关闭后测三钮行为
await page.keyboard.press('Escape');
await page.waitForTimeout(800);

// 第1枚（刷新）点击后行数/请求
const before = await page.evaluate(
  () => document.querySelectorAll('.el-table__body tbody tr').length,
);
const reqs = [];
page.on('request', (r) => {
  if (/\/api\/helm/.test(r.url()))
    reqs.push(r.method() + ' ' + new URL(r.url()).pathname);
});
await page
  .locator('.header-button-ri > button')
  .nth(0)
  .click({ timeout: 15000 });
await page.waitForTimeout(2500);
const after = await page.evaluate(
  () => document.querySelectorAll('.el-table__body tbody tr').length,
);
console.log(
  'refresh: rows ' +
    before +
    ' -> ' +
    after +
    ', requests=' +
    JSON.stringify(reqs),
);

// 第3枚（搜索）点击后筛选区可见性
await page
  .locator('.header-button-ri > button')
  .nth(2)
  .click({ timeout: 15000 });
await page.waitForTimeout(1500);
const op = await page.evaluate(() => {
  const o = document.querySelector('.operation');
  return {
    visible: o ? !!(o.offsetWidth || o.offsetHeight) : false,
    text: o ? (o.innerText || '').trim().replace(/\n+/g, '|') : null,
  };
});
console.log('after search toggle:', JSON.stringify(op));
await browser.close();
