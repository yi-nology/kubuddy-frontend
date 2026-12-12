// 复核：auth/cluster 页的行内操作（宽口径 —— 取第一数据行里的全部可见按钮）。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATH = arg('path', '/auth/users');

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 150000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 150000 });
await page.waitForTimeout(3000);
for (let r = 0; r < 5; r++) {
  await fillStable('input[type="text"], input:not([type])', 'admin');
  await fillStable('input[type="password"]', PASS);
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 30000 })
    .catch(() => {});
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 180000 })
    .catch(() => {});
  if (!/\/login/.test(page.url())) break;
  await page.waitForTimeout(3000);
}
await page.waitForTimeout(4000);
await page
  .goto(BASE + PATH, { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page.waitForTimeout(15000);
const info = await page.evaluate(() => {
  const T = (el) =>
    (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // 行容器候选：可见且含 >=2 个可见 button 的元素，取按钮最多的最小容器
  const cands = [
    ...document.querySelectorAll('tr, [class*="row"], [class*="item"]'),
  ]
    .filter(vis)
    .map((el) => ({
      el,
      btns: [...el.querySelectorAll('button, a.el-button')].filter(vis),
    }))
    .filter((c) => c.btns.length >= 2)
    .sort((a, b) => a.btns.length - b.btns.length);
  const first = cands[0];
  const btns = first
    ? first.btns.map((b) => ({
        text: T(b),
        aria: b.getAttribute('aria-label') || '',
        title: b.getAttribute('title') || '',
      }))
    : [];
  return {
    rowCls: first ? first.el.className.toString().slice(0, 60) : '',
    btns,
  };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
