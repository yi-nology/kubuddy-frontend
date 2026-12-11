// 检查复刻节点页的容量汇总条是否渲染（等它出现，最多 60s）。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://10.10.10.21:30893');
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
await page.waitForTimeout(5000);
await page
  .goto(BASE + PATH, { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
const t0 = Date.now();
let found = null;
while (Date.now() - t0 < 60000) {
  found = await page
    .evaluate(() => {
      const strip = document.querySelector('.node-capacity-strip');
      if (!strip) return null;
      const r = strip.getBoundingClientRect();
      const T = (el) =>
        (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const parent = strip.parentElement;
      return {
        text: T(strip),
        visible: r.width > 0 && r.height > 0,
        parentCls: parent ? parent.className.toString().slice(0, 50) : '',
        prevSiblings: parent
          ? [...parent.children].slice(0, 8).map((c) => T(c).slice(0, 16))
          : [],
        titles: [...strip.querySelectorAll('[title]')].map((e) =>
          e.getAttribute('title'),
        ),
      };
    })
    .catch(() => null);
  if (found) break;
  await page.waitForTimeout(2000);
}
console.log(
  JSON.stringify(
    { base: BASE, path: PATH, waitedMs: Date.now() - t0, found },
    null,
    1,
  ),
);
await browser.close();
