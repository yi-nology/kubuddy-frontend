#!/usr/bin/env node
/** dump vben 运行时路由表（定位 404 根因）。 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.argv.includes('--base')
  ? process.argv[process.argv.indexOf('--base') + 1]
  : 'http://127.0.0.1:19090';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 300)));
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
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
await page.waitForTimeout(2500);

const dump = await page.evaluate(() => {
  const app = document.querySelector('#app')?.__vue_app__;
  const router = app?.config?.globalProperties?.$router;
  if (!router)
    return {
      error: 'no router',
      keys: Object.keys(app?.config?.globalProperties || {}),
    };
  const routes = router.getRoutes().map((r) => ({
    path: r.path,
    name: String(r.name || ''),
    meta: { hide: r.meta?.hideInMenu, full: r.meta?.noBasicLayout },
  }));
  const pick = (kw) => routes.filter((r) => r.path.includes(kw)).slice(0, 12);
  return {
    total: routes.length,
    namespaces: pick('namespaces'),
    limitranges: pick('limitranges'),
    systemconfigs: pick('systemconfigs'),
    license: pick('license'),
    sample: routes.slice(0, 6),
  };
});
console.log(JSON.stringify({ dump, logs: logs.slice(0, 10) }, null, 2));
await browser.close();
