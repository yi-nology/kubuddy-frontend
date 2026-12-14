#!/usr/bin/env node
/** 捕获原版点「确认」时发给 /cluster-cache/export 的请求体。 */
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
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
  acceptDownloads: true,
});
const page = await ctx.newPage();
let captured = null;
page.on('request', (req) => {
  if (/cluster-cache\/export/.test(req.url())) {
    try {
      captured = {
        method: req.method(),
        body: req.postData(),
        headers: Object.keys(req.headers()),
      };
    } catch {}
  }
});
page.on('response', async (res) => {
  if (/cluster-cache\/export/.test(res.url())) {
    let t = '';
    try {
      t = (await res.text()).slice(0, 400);
    } catch {}
    console.log('EXPORT RESP:', res.status(), t);
  }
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
await page.goto(
  BASE +
    P +
    '?clusterId=' +
    CLUSTER +
    '&scopes=' +
    encodeURIComponent(CLUSTER + '/*'),
  { waitUntil: 'domcontentloaded', timeout: 120000 },
);
await page.waitForTimeout(6000);
await page.click('[data-testid="kb-list-export-csv"]');
await page.waitForTimeout(2500);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) =>
    /确认/.test(x.innerText || ''),
  );
  if (b) b.click();
});
await page.waitForTimeout(6000);
console.log('REQUEST:', JSON.stringify(captured, null, 1));
await browser.close();
