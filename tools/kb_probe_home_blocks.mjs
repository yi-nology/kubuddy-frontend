import { chromium } from 'playwright';
const BASE = process.argv[2];
const CLUSTER = process.argv[3] || '';
const browser = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
if (CLUSTER)
  await page.addInitScript(
    ([k, v]) => {
      try {
        localStorage.setItem(k, v);
      } catch {}
    },
    ['kubuddy-current-cluster', CLUSTER],
  );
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
await page.waitForTimeout(8000);
const blocks = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll(
    'h1,h2,h3,h4,h5,[class*="title"],[class*="Title"]',
  )) {
    const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (t && t.length <= 40) out.push(t);
  }
  return [...new Set(out)];
});
console.log('base=' + BASE + ' cluster=' + (CLUSTER || '(默认)'));
console.log('== 页内标题/区块 == (' + blocks.length + ')');
console.log(blocks.join(' | '));
await browser.close();
