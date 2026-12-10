#!/usr/bin/env node
/** 登录全过程网络记录（定位「登录 200 但不跳转」）。 */
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
function exe() {
  const c = [
    arg('exe', ''),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    chromium.executablePath(),
  ];
  const cache = process.env.HOME + '/Library/Caches/ms-playwright';
  try {
    for (const d of readdirSync(cache)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort()
      .reverse())
      c.push(
        cache +
          '/' +
          d +
          '/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      );
  } catch {}
  return c.find((x) => x && existsSync(x)) || undefined;
}
const BASE = arg('base', 'http://10.60.226.43:30893').replace(/\/$/, '');
const PASS = arg('pass', '');
const WAIT = Number(arg('wait', '12000'));
const b = await chromium.launch({
  headless: true,
  ...(exe() ? { executablePath: exe() } : {}),
});
const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
const net = [];
const errs = [];
page.on('response', async (r) => {
  const u = r.url().replace(BASE, '');
  if (!/\/api\//.test(u)) return;
  let body = '';
  try {
    body = (await r.text()).slice(0, 120);
  } catch {}
  net.push(r.status() + ' ' + u + ' ' + body.replace(/\s+/g, ' '));
});
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text().slice(0, 200));
});
page.on('requestfailed', (r) =>
  errs.push(
    'failed ' +
      r.url().replace(BASE, '') +
      ' ' +
      (r.failure()?.errorText || ''),
  ),
);
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  try {
    localStorage.clear();
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(WAIT);
const state = await page.evaluate(() => ({
  href: location.pathname + location.search,
  keys: Object.keys(localStorage).slice(0, 6),
}));
console.log(
  JSON.stringify(
    { state, net: net.slice(-14), errs: [...new Set(errs)].slice(0, 5) },
    null,
    1,
  ),
);
await b.close();
