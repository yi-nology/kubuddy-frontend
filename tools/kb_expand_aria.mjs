// 复核：行展开按钮的可访问性属性（两侧对照）。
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
// 等表格行渲染出来（慢链路上 auth 页可能要 20s+）
for (let i = 0; i < 30; i++) {
  const hasRow = await page
    .evaluate(() => !!document.querySelector('.vxe-body--row, tbody tr'))
    .catch(() => false);
  if (hasRow) break;
  await page.waitForTimeout(2000);
}
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const T = (el) =>
    (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const out = [];
  for (const el of document.querySelectorAll('button, [class*="expand"]')) {
    if (!vis(el)) continue;
    const cls = el.className.toString();
    if (!/expand/i.test(cls)) continue;
    out.push({
      tag: el.tagName,
      cls: cls.slice(0, 60),
      aria: el.getAttribute('aria-label') || '',
      ariaExpanded: el.getAttribute('aria-expanded') || '',
      title: el.getAttribute('title') || '',
      text: T(el).slice(0, 20),
    });
    if (out.length >= 4) break;
  }
  return out;
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
