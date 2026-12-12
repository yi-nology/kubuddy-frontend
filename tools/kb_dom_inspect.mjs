// DOM 口径勘察：表头容器 / 行容器 / 工具条标签 的真实结构（两侧对照用）。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATH = arg('path', '/k8s/api/nodes');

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
  const headers = [
    ...document.querySelectorAll(
      'thead, .vxe-header, .vxe-table--header-wrapper, [class*="header"]',
    ),
  ]
    .slice(0, 8)
    .map((el) => ({
      cls: el.className.toString().slice(0, 60),
      tag: el.tagName,
      txt: T(el).slice(0, 120),
      ths: el.querySelectorAll('th, .vxe-header--column, .vxe-cell').length,
    }));
  const bodies = [
    ...document.querySelectorAll(
      '.vxe-table--body-wrapper, .vxe-body, tbody, [class*="body-wrapper"]',
    ),
  ]
    .slice(0, 8)
    .map((el) => ({
      cls: el.className.toString().slice(0, 50),
      rows: el.querySelectorAll('.vxe-body--row, tr').length,
      vis: el.getBoundingClientRect().height > 0,
    }));
  return { headers, bodies };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
