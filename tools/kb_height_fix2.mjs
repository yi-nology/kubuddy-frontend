import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const CSS = `
.page:has(.kb-grid-fill) { display: flex; flex-direction: column; height: 100%; box-sizing: border-box; }
.page .kb-grid-fill { flex: 1 1 auto; min-height: 0; height: auto; }
`;
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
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
await page.waitForTimeout(2000);

const snap = () =>
  page.evaluate(() => {
    const body = document.querySelector('.vxe-table--body-wrapper');
    const wrap = document.querySelector('.vxe-grid')?.parentElement;
    const rows = [...document.querySelectorAll('.vxe-body--row')];
    const bh = body ? body.getBoundingClientRect() : null;
    const visible = bh
      ? rows.filter((r) => {
          const b = r.getBoundingClientRect();
          return b.bottom > bh.top + 1 && b.top < bh.bottom - 1;
        }).length
      : -1;
    const pageEl = document.querySelector('.page');
    return {
      bodyH: bh ? Math.round(bh.height) : -1,
      pageDisplay: pageEl ? getComputedStyle(pageEl).display : '-',
      pageH: pageEl ? Math.round(pageEl.getBoundingClientRect().height) : -1,
      rows: rows.length,
      visibleRows: visible,
      wrapH: wrap ? Math.round(wrap.getBoundingClientRect().height) : -1,
    };
  });

for (const route of [
  '/audit/event',
  '/k8s/api/pods',
  '/auth/roles',
  '/config/health',
  '/profile',
  '/helm/releases/list',
]) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3200);
  await page.addStyleTag({ content: CSS });
  await page.evaluate(() => {
    const wrap = document.querySelector('.vxe-grid')?.parentElement;
    if (wrap) wrap.classList.add('kb-grid-fill');
  });
  await page.waitForTimeout(1500);
  console.log(route.padEnd(22), JSON.stringify(await snap()));
}
await browser.close();
