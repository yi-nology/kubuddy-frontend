// DOM 口径勘察 v2：以「操作」列为锚点反推整行列集合（两侧结构不同：原版 div 网格 / 复刻 vxe）。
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
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const anchors = [...document.querySelectorAll('*')].filter((el) => {
    if (!vis(el)) return false;
    return T(el) === '操作' && el.children.length === 0;
  });
  const out = [];
  for (const a of anchors.slice(0, 3)) {
    let node = a;
    for (let d = 0; d < 8; d++) {
      const p = node.parentElement;
      if (!p) break;
      const kids = [...p.children].filter((c) => vis(c));
      if (kids.length >= 3 && kids.some((c) => T(c).includes('名称'))) {
        node = p;
        break;
      }
      node = p;
    }
    const cols = [...node.children].filter(vis).map((c) => T(c).slice(0, 16));
    const parent = node.parentElement;
    const rows = parent
      ? [...parent.children].filter(
          (c) => c.children.length === node.children.length,
        ).length
      : 0;
    out.push({ rowCls: node.className.toString().slice(0, 44), cols, rows });
  }
  return out;
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
