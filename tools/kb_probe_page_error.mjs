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
await page.addInitScript(() => {
  window.__kbErrs = [];
  window.addEventListener(
    'error',
    (e) => {
      window.__kbErrs.push({
        kind: 'error-event',
        message: e.message || '',
        filename: e.filename || '',
        lineno: e.lineno,
        colno: e.colno,
        hasError: !!e.error,
        errorMsg: e.error ? String(e.error.message || e.error) : null,
        targetTag: e.target && e.target.tagName ? e.target.tagName : null,
        targetSrc:
          e.target && e.target.src
            ? e.target.src
            : e.target && e.target.href
              ? e.target.href
              : null,
      });
    },
    true,
  );
  window.addEventListener('unhandledrejection', (e) => {
    window.__kbErrs.push({
      kind: 'rejection',
      reason: String(
        e.reason && e.reason.message ? e.reason.message : e.reason,
      ).slice(0, 200),
    });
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
await page.evaluate((p) => {
  history.pushState({}, '', p);
  window.dispatchEvent(new PopStateEvent('popstate'));
}, PATH);
await page.waitForTimeout(7000);
const errs = await page.evaluate(() => window.__kbErrs || []);
console.log('=== ' + PATH + ' window 错误事件 ===');
for (const e of errs) console.log('  ' + JSON.stringify(e));
if (!errs.length) console.log('  (无)');
const failed = await page.evaluate(() =>
  performance
    .getEntriesByType('resource')
    .filter((r) => r.responseStatus && r.responseStatus >= 400)
    .map((r) => r.responseStatus + ' ' + r.name),
);
console.log('=== 4xx/5xx 资源 ===');
for (const f of failed) console.log('  ' + f);
if (!failed.length) console.log('  (无)');
await browser.close();
