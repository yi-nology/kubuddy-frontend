import { chromium } from 'playwright';
const BASE = process.argv[2];
const CLUSTER = process.argv[3] || '';
const browser = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
if (CLUSTER) {
  await page.addInitScript(
    ([k, v]) => {
      try {
        window.localStorage.setItem(k, v);
      } catch {}
    },
    ['kubuddy-current-cluster', CLUSTER],
  );
}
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
await page.waitForTimeout(6000);
const info = await page.evaluate(() => {
  const rowSel = '.vxe-body--row, .el-table__row, tbody tr';
  const rows = [...document.querySelectorAll(rowSel)].map((r) =>
    (r.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 90),
  );
  const cards = [
    ...document.querySelectorAll('[class*="card"], [class*="Card"]'),
  ].map((c) => (c.className || '').toString().slice(0, 60));
  return {
    url: location.pathname,
    rows,
    cardCount: cards.length,
    text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 700),
  };
});
console.log(
  'base=' + BASE + '  cluster=' + (CLUSTER || '(默认)') + '  url=' + info.url,
);
console.log('表格行数=' + info.rows.length + '  卡片类元素=' + info.cardCount);
console.log('--- 行文本 ---');
for (const r of info.rows) console.log('   ' + r);
console.log('--- 正文前 600 ---');
console.log(info.text);
await browser.close();
