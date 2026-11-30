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

const measure = async (route) => {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  return await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const h = (el) => (el ? Math.round(el.getBoundingClientRect().height) : -1);
    const grid = q('.vxe-grid');
    const body = q('.vxe-table--body-wrapper');
    const bodyInner = q('.vxe-table--body');
    const table = q('.vxe-table');
    const parent = grid ? grid.parentElement : null;
    const chain = [];
    let el = grid;
    for (let i = 0; i < 5 && el; i += 1) {
      const cs = getComputedStyle(el);
      chain.push({
        cls: (el.className || '').toString().slice(0, 60),
        h: h(el),
        display: cs.display,
        flex: cs.flex,
        overflow: cs.overflow,
      });
      el = el.parentElement;
    }
    return {
      chain,
      domRows: document.querySelectorAll('.vxe-body--row').length,
      gridH: h(grid),
      parentH: h(parent),
      parentCls: parent ? (parent.className || '').toString().slice(0, 60) : '',
      tableH: h(table),
      bodyH: h(body),
      bodyInnerH: h(bodyInner),
      contentH: bodyInner ? bodyInner.scrollHeight : -1,
    };
  });
};

console.log('AUDIT', JSON.stringify(await measure('/audit/event'), null, 1));
console.log('PODS', JSON.stringify(await measure('/k8s/api/pods'), null, 1));
await browser.close();
