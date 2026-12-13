#!/usr/bin/env node
/** 诊断：configmaps 点「导出 CSV」后 DOM 出现了什么。 */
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
});
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') console.log('CONSOLE-ERR:', m.text().slice(0, 150));
});
page.on('request', (r) => {
  if (/export|csv/i.test(r.url()))
    console.log('REQ:', r.method(), r.url().slice(0, 140));
});
page.on('response', async (r) => {
  if (/export|csv/i.test(r.url())) {
    let t = '';
    try {
      t = (await r.text()).slice(0, 150);
    } catch {}
    console.log('RESP:', r.status(), r.url().slice(0, 120), t);
  }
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

await page.goto(BASE + P + '?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4000);
await page
  .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(1000);

const before = await page.evaluate(() => document.body.children.length);
console.log('body children before:', before);

await page
  .locator('button:has-text("导出 CSV")')
  .first()
  .click({ timeout: 10000 })
  .catch((e) => console.log('click fail', String(e).slice(0, 80)));
await page.waitForTimeout(3000);

const after = await page.evaluate(() => {
  const kids = Array.from(document.body.children).map((c) => ({
    cls: (c.className || '').toString().slice(0, 60),
    visible: !!(c.offsetWidth || c.offsetHeight),
    text: (c.innerText || '').trim().slice(0, 80),
  }));
  const vis = kids.filter((k) => k.visible);
  return {
    total: kids.length,
    visible: vis,
    lastChild: document.body.lastElementChild
      ? {
          cls: (document.body.lastElementChild.className || '')
            .toString()
            .slice(0, 80),
          html: document.body.lastElementChild.outerHTML.slice(0, 500),
        }
      : null,
  };
});
console.log('body children after:', after.total);
console.log('visible:', JSON.stringify(after.visible, null, 1).slice(0, 1200));
console.log('lastChild:', JSON.stringify(after.lastChild));
await browser.close();
