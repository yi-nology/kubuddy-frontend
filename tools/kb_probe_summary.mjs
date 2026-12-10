// 探针：节点页汇总条与占用条为何没出来（抓 console + 汇总条 DOM）。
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
  viewport: { width: 1600, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text().slice(0, 200));
});
page.on('pageerror', (e) => errs.push('PAGEERROR ' + String(e).slice(0, 200)));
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
  .goto(BASE + '/k8s/api/nodes', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(45000);
const out = await page.evaluate(() => {
  const bar = document.querySelector('.node-summary');
  return {
    hasSummary: !!bar,
    summaryText: bar
      ? (bar.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300)
      : '',
    capacityInner: [
      ...document.querySelectorAll('.node-capacity-progress'),
    ].map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()),
    capacityTitle: [...document.querySelectorAll('.kb-capacity')].map((el) =>
      el.getAttribute('title'),
    ),
    summaryHtml: bar ? bar.innerHTML.slice(0, 700) : '',
  };
});
out.errors = errs.slice(0, 6);
console.log(JSON.stringify(out, null, 1));
await browser.close();
