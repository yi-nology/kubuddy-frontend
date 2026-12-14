import { chromium } from 'playwright';
const BASE = process.argv[2];
const PATH = process.argv[3];
const PASS = process.env.KB_PASS;
const browser = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1600, height: 950 },
  locale: 'zh-CN',
});
const bad = [];
page.on('response', async (res) => {
  if (res.status() >= 400) {
    let body = '';
    try {
      body = (await res.text()).slice(0, 300);
    } catch {}
    bad.push({
      status: res.status(),
      url: res.url().replace(BASE, ''),
      body: body.replace(/\s+/g, ' ').slice(0, 200),
    });
  }
});
page.on('console', (m) => {
  if (m.type() === 'error')
    console.log('[console.error]', (m.text() || '').slice(0, 200));
});
await page.goto(BASE + '/login', {
  waitUntil: 'domcontentloaded',
  timeout: 90000,
});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill(process.env.KB_USER || 'admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 30000 })
  .catch(() => {});
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(2500);
bad.length = 0;
await page.goto(BASE + PATH, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(6000);
console.log('=== ' + PATH + ' 失败请求 ===');
for (const b of bad)
  console.log('  ' + b.status + ' ' + b.url + '  :: ' + b.body);
if (!bad.length) console.log('  (无 4xx/5xx)');
const txt = await page
  .locator('body')
  .innerText()
  .catch(() => '');
console.log('=== 页面可见文本（前 600 字） ===');
console.log(txt.replace(/\n{2,}/g, '\n').slice(0, 600));
await browser.close();
