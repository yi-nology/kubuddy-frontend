// 量表宽：原版（el-table scrollbar wrap）与复刻（页面容器）各是多少。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 90000 });
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 20000 });
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(1500);
await page
  .goto(BASE + '/cluster/clusters', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(25000);
const out = await page.evaluate(() => {
  const wrap = document.querySelector('.el-table .el-scrollbar__wrap');
  const table = document.querySelector('.el-table');
  const vxe = document.querySelector('.vxe-table');
  const page_ = document.querySelector('.page');
  const ths = [...document.querySelectorAll('th')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  return {
    origScrollWrap: wrap ? wrap.clientWidth : null,
    origTable: table ? table.clientWidth : null,
    vxeTable: vxe ? vxe.clientWidth : null,
    pageBox: page_ ? page_.clientWidth : null,
    bodyWidth: document.body.clientWidth,
    thWidths: ths.map((t) => Math.round(t.getBoundingClientRect().width)),
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
