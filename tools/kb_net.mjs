import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 950 },
});
const page = await ctx.newPage();
const reqs = [];
page.on('request', (r) =>
  reqs.push({ u: r.url().replace(BASE, ''), t: r.resourceType() }),
);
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
await page.waitForTimeout(4000);
const byType = {};
for (const r of reqs) byType[r.t] = (byType[r.t] || 0) + 1;
console.log('首屏（含登录）请求类型分布:', JSON.stringify(byType));
console.log('JS chunk 数:', reqs.filter((r) => r.t === 'script').length);
console.log('API 请求:');
for (const r of reqs
  .filter((r) => r.u.startsWith('/api') || r.u.startsWith('/k8s'))
  .slice(0, 25))
  console.log('  ', r.u.slice(0, 110));
const total = await page.evaluate(() =>
  performance
    .getEntriesByType('resource')
    .reduce((s, e) => s + (e.transferSize || 0), 0),
);
console.log('传输字节(首屏):', Math.round(total / 1024) + 'KB');
const nav = await page.evaluate(() => {
  const n = performance.getEntriesByType('navigation')[0];
  return n
    ? {
        dcl: Math.round(n.domContentLoadedEventEnd),
        load: Math.round(n.loadEventEnd),
      }
    : null;
});
console.log('导航时序:', JSON.stringify(nav));
await browser.close();
