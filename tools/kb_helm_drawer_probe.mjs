#!/usr/bin/env node
/** 探针10：现网原版 helm 列表页 —— 列设置抽屉完整规格 + 刷新钮行为。 */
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
const reqs = [];
page.on('request', (r) => {
  if (/\/api\//.test(r.url()))
    reqs.push(r.method() + ' ' + new URL(r.url()).pathname);
});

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

// ① 列设置抽屉（第 2 枚圆钮 = operation 图标 M389.44）
await page
  .locator('.header-button-ri > button')
  .nth(1)
  .click({ timeout: 15000 });
await page.waitForTimeout(2000);
const drawer = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  if (!d) return null;
  const r = d.getBoundingClientRect();
  const heads = Array.from(
    d.querySelectorAll(
      '.el-drawer__header, .el-drawer__title, .el-drawer__header h2, .el-drawer__header span',
    ),
  ).map((e) => (e.innerText || '').trim());
  const rows = Array.from(d.querySelectorAll('tr, .el-checkbox-group > *')).map(
    (tr) => {
      const cells = Array.from(tr.querySelectorAll('td, .el-checkbox')).map(
        (c) => ({
          t: (c.innerText || '').trim(),
          cb: c.querySelectorAll('input[type=checkbox]').length,
          sw: c.querySelectorAll('.el-switch').length,
        }),
      );
      return cells;
    },
  );
  const btns = Array.from(d.querySelectorAll('button')).map((b) => ({
    t: (b.innerText || '').trim(),
    cls: b.className,
    disabled: b.disabled,
  }));
  return {
    width: Math.round(r.width),
    height: Math.round(r.height),
    dir: getComputedStyle(d).direction,
    className: d.className,
    heads,
    rows,
    btns,
    text: (d.innerText || '').trim().replace(/\n+/g, ' | ').slice(0, 1500),
    html: d.outerHTML.slice(0, 2500),
  };
});
console.log('DRAWER', JSON.stringify(drawer, null, 1).slice(0, 5000));

// 关闭抽屉
await page.keyboard.press('Escape');
await page.waitForTimeout(800);

// ② 刷新钮（第 1 枚）
reqs.length = 0;
await page
  .locator('.header-button-ri > button')
  .nth(0)
  .click({ timeout: 15000 });
await page.waitForTimeout(2500);
console.log('REFRESH requests:', JSON.stringify(reqs));
const toast = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.el-message, .el-notification')).map(
    (e) => (e.innerText || '').trim(),
  ),
);
console.log('toast', JSON.stringify(toast));

// ③ 搜索钮（第 3 枚）行为
await page
  .locator('.header-button-ri > button')
  .nth(2)
  .click({ timeout: 15000 });
await page.waitForTimeout(1500);
const afterSearch = await page.evaluate(() => {
  const op = document.querySelector('.operation');
  return {
    opText: op ? (op.innerText || '').trim().replace(/\n+/g, ' | ') : null,
    opVisible: op ? !!(op.offsetWidth || op.offsetHeight) : false,
  };
});
console.log('after search toggle:', JSON.stringify(afterSearch));

writeFileSync('/tmp/helm-drawer-orig.json', JSON.stringify(drawer, null, 1));
await browser.close();
