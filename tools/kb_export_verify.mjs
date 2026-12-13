#!/usr/bin/env node
/** 验证：① pods 表头 vs 导出对话框列（专属列是否生效）② configmaps 的数据请求与行数。 */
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
const reqs = [];
page.on('request', (r) => {
  if (
    /cluster-cache|\/api\//.test(r.url()) &&
    !/login|menu|profile/.test(r.url())
  )
    reqs.push(
      r.method() +
        ' ' +
        new URL(r.url()).pathname +
        new URL(r.url()).search.slice(0, 90),
    );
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
await page.evaluate(() =>
  document
    .querySelectorAll('.el-notification, .el-message')
    .forEach((e) => e.remove()),
);

// ① pods：表头 vs 对话框列
await page.goto(BASE + '/k8s/api/pods?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4500);
await page
  .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(1200);
const heads = await page.evaluate(() =>
  Array.from(
    document.querySelectorAll('.el-table__header th, .vxe-header--column'),
  )
    .map((th) => (th.innerText || '').trim())
    .filter(Boolean),
);
await page
  .locator('button:has-text("导出 CSV")')
  .first()
  .click({ timeout: 10000 })
  .catch(() => {});
await page.waitForTimeout(2500);
const dlgCols = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.el-checkbox'))
    .map((c) => (c.innerText || '').trim())
    .filter(Boolean),
);
console.log('PODS heads  :', JSON.stringify(heads));
console.log('PODS dialog :', JSON.stringify(dlgCols));
await page.keyboard.press('Escape').catch(() => {});
await page.waitForTimeout(800);

// ② configmaps：请求与行数
reqs.length = 0;
await page.goto(BASE + '/k8s/api/configmaps?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(5000);
await page
  .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
  .catch(() => {});
const cm = await page.evaluate(() => {
  const rows = document.querySelectorAll(
    '.el-table__body tr, .vxe-body--row',
  ).length;
  const empty = (
    document.querySelector('.el-table__empty-text, .el-empty__description')
      ?.innerText || ''
  ).trim();
  const scope = Array.from(
    document.querySelectorAll('.el-tag, .scope-chip, [class*=scope]'),
  )
    .map((t) => (t.innerText || '').trim())
    .filter(Boolean)
    .slice(0, 6);
  return { rows, empty: empty.slice(0, 60), scope };
});
console.log('CONFIGMAPS  :', JSON.stringify(cm));
console.log(
  'requests    :',
  JSON.stringify(reqs.filter((x) => /configmap|resource=/.test(x)).slice(0, 5)),
);
await browser.close();
