import { chromium } from 'playwright';
const BASE = process.argv[2];
const CLUSTER = process.argv[3] || '';
const PATHS = (process.argv[4] || '').split(',').filter(Boolean);
const browser = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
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
const all = [];
page.on('request', (r) => {
  const u = r.url();
  if (u.startsWith(BASE) && /\/(api|k8s-api)\//.test(u))
    all.push(decodeURIComponent(u.replace(BASE, '')));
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
await page.waitForTimeout(2000);
for (const p of PATHS) {
  all.length = 0;
  await page.evaluate((x) => {
    history.pushState({}, '', x);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, p);
  await page.waitForTimeout(7000);
  const mine = all.filter((u) => !/\/namespaces$/.test(u));
  console.log(
    '\n=== ' +
      p +
      '  (共 ' +
      all.length +
      ' 个 API 请求，排除跨集群 namespaces 预载后 ' +
      mine.length +
      ') ===',
  );
  for (const u of [...new Set(mine)].slice(0, 12))
    console.log('    ' + u.slice(0, 170));
  if (!mine.length) console.log('    (除 namespaces 预载外无任何请求)');
}
await browser.close();
