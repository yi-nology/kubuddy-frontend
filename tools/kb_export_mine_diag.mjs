#!/usr/bin/env node
/** 诊断复刻侧点「确认」后的行为（网络请求 / 下载 / 报错）。 */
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
page.on('download', (d) => console.log('DOWNLOAD:', d.suggestedFilename()));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('CONSOLE-ERR:', m.text().slice(0, 200));
});
page.on('response', async (r) => {
  if (/export|csv/i.test(r.url()))
    console.log('RESP:', r.status(), r.url().slice(0, 130));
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

await page
  .click('[data-testid="kb-list-export-csv"]')
  .catch((e) => console.log('open fail'));
await page.waitForTimeout(2500);
const dlgInfo = await page.evaluate(() => {
  const box = document.querySelector('.export-csv');
  return {
    hasBox: !!box,
    cols: box
      ? Array.from(box.querySelectorAll('.el-checkbox'))
          .map((c) => (c.innerText || '').trim())
          .filter(Boolean)
      : [],
    meta: box
      ? (box.querySelector('.export-csv__meta')?.innerText || '').trim()
      : '',
    btns: Array.from(document.querySelectorAll('button'))
      .filter((b) => /确认|取消/.test(b.innerText || ''))
      .map((b) => b.innerText.trim()),
  };
});
console.log('DLG:', JSON.stringify(dlgInfo));

await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) =>
    /确认/.test(x.innerText || ''),
  );
  if (b) b.click();
});
await page.waitForTimeout(8000);
const after = await page.evaluate(() => ({
  toast: Array.from(
    document.querySelectorAll('.el-message, .el-notification'),
  ).map((e) => (e.innerText || '').trim()),
  dialogOpen: !!document.querySelector('.el-dialog'),
}));
console.log('AFTER:', JSON.stringify(after));
await browser.close();
