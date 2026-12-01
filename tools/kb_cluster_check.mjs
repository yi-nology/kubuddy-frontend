#!/usr/bin/env node
/** KuBuddy vben 版 —— 顶栏集群选择器取值排查。 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const BASE = arg('base', 'http://127.0.0.1:19090');

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const apis = [];
page.on('response', async (res) => {
  const u = res.url();
  if (u.includes('/v4/cluster')) {
    let body = '';
    try {
      body = (await res.text()).slice(0, 500);
    } catch {}
    apis.push({ url: u.slice(0, 140), status: res.status(), body });
  }
});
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
await page.waitForTimeout(3500);

const info = {
  pickerText: await page
    .locator('.cluster-picker')
    .first()
    .innerText()
    .catch(() => ''),
  pickerInput: await page
    .locator('.cluster-picker input')
    .first()
    .inputValue()
    .catch(() => ''),
  pickerHtml: await page
    .locator('.cluster-picker')
    .first()
    .evaluate((el) => el.outerHTML.slice(0, 1200))
    .catch(() => ''),
  stored: await page.evaluate(() =>
    localStorage.getItem('kubuddy-current-cluster'),
  ),
  apis,
};
console.log(JSON.stringify(info, null, 2));
await browser.close();
