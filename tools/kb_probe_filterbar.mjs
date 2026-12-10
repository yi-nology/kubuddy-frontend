// 一次性探针：复刻侧节点页是否渲染了 kb-filter-bar。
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
await page.waitForTimeout(35000);
const out = await page.evaluate(() => {
  const bar = document.querySelector('.kb-filter-bar');
  const cap = document.querySelectorAll('.node-capacity-progress');
  return {
    hasBar: !!bar,
    barText: bar
      ? (bar.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120)
      : '',
    barParent: bar
      ? (bar.parentElement?.className || '').toString().slice(0, 60)
      : '',
    capacityCount: cap.length,
    capacity: [...cap].map((el) =>
      (el.textContent || '').replace(/\s+/g, ' ').trim(),
    ),
    addFilterButtons: [...document.querySelectorAll('button')]
      .map((b) => (b.innerText || '').trim())
      .filter((t) => t.includes('筛选')),
    barHtml: bar ? bar.innerHTML.slice(0, 1200) : '',
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
