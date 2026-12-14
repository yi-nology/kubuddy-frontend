import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const creds = {};
for (const l of readFileSync(
  join(homedir(), '.kb-local/kubuddy-admin.env'),
  'utf8',
).split('\n')) {
  if (l.startsWith('#') || !l.includes('=')) continue;
  const [k, ...r] = l.split('=');
  creds[k.trim()] = r.join('=').trim();
}
const BASE = 'http://10.60.226.43:30893';
const browser = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await page
  .locator(
    '[data-testid=username-input] input, input[data-testid=username-input]',
  )
  .first()
  .fill(creds.KUBUDDY_ADMIN_USER);
await page
  .locator(
    '[data-testid=password-input] input, input[data-testid=password-input]',
  )
  .first()
  .fill(creds.KUBUDDY_ADMIN_PASSWORD);
await page.locator('[data-testid=login-btn]').click();
await page
  .waitForURL((u) => !u.pathname.includes('/auth/login'), { timeout: 30000 })
  .catch(() => {});
await page.evaluate(() =>
  localStorage.setItem('kuboard-current-cluster', 'a1nexfdjki68'),
);
const path = '/k8s/a1nexfdjki68/api/v1/namespaces/default/configmaps';
await page.evaluate((pp) => {
  window.history.pushState({}, '', pp);
  window.dispatchEvent(new PopStateEvent('popstate'));
}, path);
await page.waitForTimeout(8000);
const info = await page.evaluate(() => {
  const vis = (e) => !!(e.offsetParent !== null || e.getClientRects().length);
  const main = document.querySelector(
    'main.el-main, main#__vben_main_content, main',
  );
  const rowsAll = [
    ...document.querySelectorAll('.vxe-body--row, .el-table__row, tbody tr'),
  ].filter(vis);
  const rowsMain = main
    ? [
        ...main.querySelectorAll('.vxe-body--row, .el-table__row, tbody tr'),
      ].filter(vis)
    : [];
  const totals = [
    ...document.querySelectorAll('.el-pagination__total, .vxe-pager--total'),
  ]
    .filter(vis)
    .map((e) => e.innerText.trim());
  const totalsMain = main
    ? [...main.querySelectorAll('.el-pagination__total, .vxe-pager--total')]
        .filter(vis)
        .map((e) => e.innerText.trim())
    : [];
  const where = rowsAll.map((r) => {
    const m = r.closest('main');
    return m ? 'main' : 'OUTSIDE-main';
  });
  const outside = rowsAll
    .filter((r) => !r.closest('main'))
    .slice(0, 3)
    .map((r) => ({
      cls: r.className,
      parent: r.parentElement?.className,
      txt: (r.innerText || '').slice(0, 40),
    }));
  return {
    url: location.pathname,
    all: rowsAll.length,
    main: rowsMain.length,
    totals,
    totalsMain,
    outsideCount: where.filter((w) => w === 'OUTSIDE-main').length,
    outside,
    tables: document.querySelectorAll('table').length,
    vxe: document.querySelectorAll('[class*=vxe]').length,
    elTable: document.querySelectorAll('.el-table').length,
    trs: document.querySelectorAll('tr').length,
    mainFound: !!main,
    mainTag: main ? main.tagName + '.' + main.className : '',
    body: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400),
  };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
