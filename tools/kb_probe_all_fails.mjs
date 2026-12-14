import { chromium } from 'playwright';
const BASE = process.argv[2];
const PATH = process.argv[3];
const TIMES = Number(process.argv[4] || '1');
const browser = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
for (let n = 1; n <= TIMES; n++) {
  const ctx = await browser.newContext({
    viewport: { width: 1600, height: 950 },
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  const bad = [];
  page.on('response', async (res) => {
    if (res.status() < 400) return;
    let body = '';
    try {
      body = (await res.text()).slice(0, 120);
    } catch {}
    bad.push(
      res.status() +
        '  ' +
        decodeURIComponent(res.url().replace(BASE, '')) +
        '  ' +
        body.replace(/\s+/g, ' '),
    );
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
  await page
    .locator('input[type="password"]')
    .first()
    .fill(process.env.KB_PASS);
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 30000 })
    .catch(() => {});
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(2000);
  bad.length = 0;
  await page.evaluate((p) => {
    history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, PATH);
  await page.waitForTimeout(8000);
  console.log('--- 第 ' + n + ' 次 --- 失败 ' + bad.length + ' 条');
  for (const b of bad) console.log('   ' + b);
  await ctx.close();
}
await browser.close();
