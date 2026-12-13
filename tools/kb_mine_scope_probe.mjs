#!/usr/bin/env node
/** 复刻侧：configmaps 页在 scopes 参数下的请求与行数。 */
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
const reqs = [];
page.on('request', (r) => {
  if (/cluster-cache\?/.test(r.url()))
    reqs.push(new URL(r.url()).search.slice(0, 240));
});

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

reqs.length = 0;
await page.goto(
  BASE + P + '?clusterId=' + CLUSTER + (QUERY ? '&' + QUERY : ''),
  { waitUntil: 'domcontentloaded', timeout: 120000 },
);
await page.waitForTimeout(6000);
const st = await page.evaluate(() => {
  const b = document.querySelector('[data-testid="kb-list-export-csv"]');
  return {
    url: location.href,
    rows: document.querySelectorAll('.el-table__body tr, .vxe-body--row')
      .length,
    exportDisabled: b
      ? b.disabled || b.classList.contains('is-disabled')
      : null,
    chip: (
      document.querySelector('[data-testid="kb-scope-summary"], .kb-scope-chip')
        ?.innerText || ''
    ).trim(),
    empty: (
      document.querySelector('.el-empty__description, .el-table__empty-text')
        ?.innerText || ''
    )
      .trim()
      .slice(0, 80),
  };
});
console.log('STATE', JSON.stringify(st, null, 1));
console.log('REQS', JSON.stringify(reqs.slice(0, 3), null, 1));
await browser.close();
