#!/usr/bin/env node
/** 调试：原版登录流程（radio userSource + 提交响应）。 */
import { chromium } from 'playwright';
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const U = process.argv[2],
  P = process.argv[3];
const browser = await chromium.launch({ executablePath: EXE, headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
page.on('response', async (r) => {
  if (/login/i.test(r.url())) {
    let t = '';
    try {
      t = (await r.text()).slice(0, 200);
    } catch {}
    console.log('RESP', r.status(), r.url(), t);
  }
});
await page.goto('http://127.0.0.1:19082/login', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1500);
const radios = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.el-radio-button')).map((r) => ({
    t: (r.innerText || '').trim(),
    checked: r.className.includes('is-active'),
  })),
);
console.log('radios', JSON.stringify(radios));
await page.locator('input[type="text"], input:not([type])').first().fill(U);
await page.locator('input[type="password"]').first().fill(P);
await page.locator('button:has-text("登录")').first().click();
await page.waitForTimeout(6000);
console.log('url', page.url());
await browser.close();
