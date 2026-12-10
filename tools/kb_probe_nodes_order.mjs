// 一次性探针：原版节点页的元素顺序（筛选条 / 缓存按钮 / 资源占用条 / 表格）。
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
await page.waitForTimeout(30000);
const out = await page.evaluate(() => {
  const sels = [
    '.kb-filter-bar',
    '.kb-cache-trigger',
    '.node-capacity-progress',
    '.el-table',
    '.kb-list__search',
    '.table-search',
  ];
  const res = [];
  for (const s of sels) {
    for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      res.push({
        sel: s,
        y: Math.round(r.y),
        x: Math.round(r.x),
        parent: (el.parentElement?.className || '').toString().slice(0, 60),
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90),
      });
    }
  }
  res.sort((a, b) => a.y - b.y);
  return res;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
