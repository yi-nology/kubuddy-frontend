#!/usr/bin/env node
/** 复刻侧：点「导出 CSV」后到底发生了什么（DOM 变化 + console + 错误）。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const P = arg('path', '/k8s/api/namespaces');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text().slice(0, 250));
});
page.on('pageerror', (e) => errs.push('PAGEERROR ' + String(e).slice(0, 300)));
const reqs = [];
page.on('request', (r) => {
  if (/export/i.test(r.url()))
    reqs.push(r.method() + ' ' + r.url().slice(0, 150));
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

await page.goto(BASE + P + '?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(5000);
errs.length = 0;
reqs.length = 0;

await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button, .el-button')).find(
    (x) => /导出\s*CSV/.test((x.innerText || '').trim()),
  );
  if (b) b.click();
});
await page.waitForTimeout(3000);

const d = await page.evaluate(() => {
  const overlays = Array.from(
    document.querySelectorAll(
      '.el-overlay, .el-dialog, .el-drawer, [class*=dialog], [class*=modal]',
    ),
  ).map((e) => ({
    cls: (e.className || '').toString().slice(0, 60),
    visible: !!(e.offsetWidth || e.offsetHeight),
    text: (e.innerText || '').trim().replace(/\s+/g, ' | ').slice(0, 200),
  }));
  const checks = Array.from(document.querySelectorAll('.el-checkbox'))
    .map((c) => (c.innerText || '').trim())
    .filter(Boolean);
  return {
    overlays: overlays.filter((o) => o.visible),
    allOverlays: overlays.length,
    checkboxCount: checks.length,
    checks: checks.slice(0, 10),
    bodyTail: document.body.innerText.trim().replace(/\s+/g, ' ').slice(-300),
  };
});
console.log('after click:', JSON.stringify(d, null, 1));
console.log('export requests:', JSON.stringify(reqs));
console.log('errors:', errs.slice(0, 6));
await browser.close();
