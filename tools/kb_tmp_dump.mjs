import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const base = 'http://127.0.0.1:19090';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text().slice(0, 200));
});
page.on('pageerror', (e) => errs.push('PAGEERROR ' + String(e).slice(0, 200)));

await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
await page
  .evaluate(() => {
    try {
      localStorage.clear();
    } catch {}
  })
  .catch(() => {});
await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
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
await page.waitForTimeout(2500);

for (const p of [
  '/k8s/api/configmaps',
  '/k8s/api/nodes',
  '/k8s/api/pods',
  '/k8s/api/services',
  '/k8s/api/namespaces',
]) {
  errs.length = 0;
  await page.goto(base + p, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    const ths = [...document.querySelectorAll('.vxe-header--column, th')]
      .map((e) => e.textContent.trim())
      .filter(Boolean);
    const grids = document.querySelectorAll('.vxe-grid, .vxe-table').length;
    const rows = document.querySelectorAll('.vxe-body--row').length;
    const body = (document.body.innerText || '')
      .replace(/\s+/g, ' ')
      .slice(0, 400);
    return { ths, grids, rows, body };
  });
  console.log('=====', p);
  console.log('  grids=', info.grids, 'rows=', info.rows);
  console.log('  headers=', JSON.stringify(info.ths));
  console.log('  body=', info.body);
  console.log('  errors=', JSON.stringify(errs));
}
await browser.close();
