import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
let phase = 'boot';
const seen = new Map();
page.on('response', async (res) => {
  const u = res.url();
  if (!/\.(js|css)(\?|$)/.test(u)) return;
  if (seen.has(u)) return;
  try {
    const b = await res.body();
    seen.set(u, { phase, kb: Math.round(b.length / 1024) });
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
await page.waitForTimeout(3500);
phase = 'home';
await page.goto(BASE + '/k8s/api/pods', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
phase = 'pods';
await page.waitForTimeout(1000);
const byPhase = {};
for (const v of seen.values()) {
  byPhase[v.phase] = byPhase[v.phase] || { n: 0, kb: 0 };
  byPhase[v.phase].n++;
  byPhase[v.phase].kb += v.kb;
}
for (const [k, v] of Object.entries(byPhase))
  console.log(
    k.padEnd(6),
    String(v.n).padStart(3) + ' 个资源',
    String(v.kb).padStart(6) + ' KB',
  );
const nav = await page.evaluate(() => {
  const n = performance.getEntriesByType('navigation')[0];
  return n ? { dcl: Math.round(n.domContentLoadedEventEnd) } : null;
});
console.log('导航 DCL:', JSON.stringify(nav));
await browser.close();
