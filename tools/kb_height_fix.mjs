import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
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
    const pageEl = document.querySelector('.page');
    const rows = [...document.querySelectorAll('.vxe-body--row')];
    const bh = body ? body.getBoundingClientRect() : null;
    const visible = bh
      ? rows.filter((r) => {
          const b = r.getBoundingClientRect();
          return b.bottom > bh.top + 1 && b.top < bh.bottom - 1;
        }).length
      : -1;
    return {
      bodyH: bh ? Math.round(bh.height) : -1,
      wrapH: wrap ? Math.round(wrap.getBoundingClientRect().height) : -1,
      wrapCls: wrap ? wrap.className : '',
      pageH: pageEl ? Math.round(pageEl.getBoundingClientRect().height) : -1,
      rows: rows.length,
      visibleRows: visible,
    };
  });

await page.goto(BASE + '/audit/event', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
console.log('BEFORE', JSON.stringify(await snap()));

// 注入候选 CSS
await page.addStyleTag({
  content: `
    .page { display: flex !important; flex-direction: column !important; height: 100% !important; box-sizing: border-box; }
    .page > .kb-grid-fill { flex: 1 1 auto !important; min-height: 0 !important; height: auto !important; }
  `,
});
await page.evaluate(() => {
  const wrap = document.querySelector('.vxe-grid')?.parentElement;
  if (wrap) wrap.classList.add('kb-grid-fill');
});
await page.waitForTimeout(2000);
console.log('AFTER ', JSON.stringify(await snap()));
await page.screenshot({ path: '/tmp/kb_audit_heightfix.png' });

// 换页看是否仍正常
await page.goto(BASE + '/k8s/api/pods', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
console.log('PODS  ', JSON.stringify(await snap()));
await browser.close();
