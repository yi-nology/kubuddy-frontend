#!/usr/bin/env node
/** 定位具体页面的失败请求（URL + 状态码 + 响应体）。 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const ROUTES = [
  '/audit/event',
  '/auth/users',
  '/auth/groups',
  '/auth/roles',
  '/profile/mfa',
];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill('Kuboard123');
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(2000);

const out = {};
for (const route of ROUTES) {
  const fails = [];
  const onRes = async (res) => {
    if (res.status() >= 400) {
      let body = '';
      try {
        body = (await res.text()).slice(0, 220);
      } catch {}
      fails.push({
        status: res.status(),
        url: res.url().replace(BASE, ''),
        body,
      });
    }
  };
  page.on('response', onRes);
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  page.off('response', onRes);
  out[route] = fails;
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
