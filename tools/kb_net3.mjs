import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const t0 = Date.now();
const list = [];
page.on('response', async (res) => {
  if (res.request().resourceType() !== 'script') return;
  try {
    const b = await res.body();
    list.push({
      at: Date.now() - t0,
      n: res.url().split('/').pop(),
      kb: Math.round(b.length / 1024),
    });
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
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
await page.waitForTimeout(5000);
console.log('登录后首屏脚本（按时间）:');
for (const s of list.filter((x) => x.at > 2000))
  console.log(
    '  ',
    String(s.at).padStart(5) + 'ms',
    String(s.kb).padStart(4) + 'KB',
    s.n,
  );
console.log('登录前脚本数:', list.filter((x) => x.at <= 2000).length);
await browser.close();
