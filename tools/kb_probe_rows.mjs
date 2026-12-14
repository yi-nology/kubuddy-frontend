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
const reqs = [];
page.on('response', (r) => {
  if (/cluster-cache|k8s-api/.test(r.url()))
    reqs.push(r.status() + ' ' + decodeURIComponent(r.url().replace(BASE, '')));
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
  reqs.length = 0;
  await page.evaluate((x) => {
    history.pushState({}, '', x);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, p);
  await page.waitForTimeout(7000);
  const info = await page.evaluate(() => {
    const rows = [
      ...document.querySelectorAll('.vxe-body--row, .el-table__row, tbody tr'),
    ];
    const visible = rows.filter((r) => r.getClientRects().length > 0);
    const body = (document.body.innerText || '').replace(/\s+/g, ' ');
    const m = body.match(/共\s*([0-9,]+)\s*条/);
    return {
      rowsAll: rows.length,
      rowsVisible: visible.length,
      total: m ? m[1] : null,
      empty: /暂无数据|暂无内容|没有数据/.test(body),
      tail: body.slice(-260),
    };
  });
  console.log('\n=== ' + p + ' ===');
  console.log(
    '  行(全部)=' +
      info.rowsAll +
      '  行(可见)=' +
      info.rowsVisible +
      '  分页总数=' +
      info.total +
      '  空态=' +
      info.empty,
  );
  console.log('  尾部文本: ' + info.tail);
  console.log('  相关请求:');
  for (const q of [...new Set(reqs)].slice(-6))
    console.log('    ' + q.slice(0, 150));
}
await browser.close();
