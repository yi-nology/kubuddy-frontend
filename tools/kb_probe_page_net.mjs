import { chromium } from 'playwright';
const BASE = process.argv[2];
const PATH = process.argv[3];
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
  if (res.status() < 400) return;
  const u = res.url();
  if (!/\/api\//.test(u) && !/k8s-api/.test(u)) return;
  let body = '';
  try {
    body = (await res.text()).slice(0, 260);
  } catch {}
  bad.push({
    status: res.status(),
    url: u.replace(BASE, ''),
    body: body.replace(/\s+/g, ' '),
  });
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
await page.locator('input[type="password"]').first().fill(process.env.KB_PASS);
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
await page.evaluate((p) => {
  history.pushState({}, '', p);
  window.dispatchEvent(new PopStateEvent('popstate'));
}, PATH);
await page.waitForTimeout(9000);
console.log('=== ' + PATH + ' 失败接口 ===');
for (const b of bad)
  console.log(
    '  ' + b.status + '  ' + decodeURIComponent(b.url) + '\n       ' + b.body,
  );
if (!bad.length) console.log('  (无)');
await browser.close();
