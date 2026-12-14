#!/usr/bin/env node
/** 诊断原版点「确认」后的行为（是否 download 事件 / 直接写文件 / 报错）。 */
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
page.on('download', (d) =>
  console.log('DOWNLOAD EVENT:', d.suggestedFilename()),
);
page.on('console', (m) => {
  if (m.type() === 'error') console.log('CONSOLE-ERR:', m.text().slice(0, 200));
});
page.on('response', async (r) => {
  if (/export|csv/i.test(r.url()))
    console.log('RESP:', r.status(), r.url().slice(0, 120));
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
  .catch((e) => console.log('open fail', String(e).slice(0, 80)));
await page.waitForTimeout(2500);

const dlg = await page.evaluate(() => {
  const box = document.querySelector('.export-csv');
  if (!box) return null;
  const html = box.parentElement
    ? box.parentElement.outerHTML.slice(0, 4000)
    : '';
  const btns = Array.from(document.querySelectorAll('button'))
    .filter((b) => /确认|取消/.test(b.innerText || ''))
    .map((b) => ({ t: b.innerText.trim(), cls: b.className.slice(0, 70) }));
  return { html, btns };
});
console.log('DIALOG btns:', JSON.stringify(dlg?.btns));
console.log('DIALOG html:', (dlg?.html || '').slice(0, 1500));

// 点确认
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) =>
    /确认/.test(x.innerText || ''),
  );
  if (b) b.click();
});
await page.waitForTimeout(6000);
const after = await page.evaluate(() => ({
  url: location.href,
  body: document.body.innerText.trim().replace(/\s+/g, ' ').slice(-300),
}));
console.log('AFTER:', JSON.stringify(after));
await browser.close();
