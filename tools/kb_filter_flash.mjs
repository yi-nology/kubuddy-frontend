// 探针：资源页筛选区在首屏加载过程中的**项集合变化序列**（看有没有闪变）。
// 用法: KB_PASS=xxx node tools/kb_filter_flash.mjs --base http://… --path /k8s/api/events
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:5175');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATH = arg('path', '/k8s/api/events');
const SECONDS = Number(arg('seconds', '25'));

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
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 150000 });
await page.waitForTimeout(3000);
async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 150000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}
for (let round = 1; round <= 5; round++) {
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

const seq = [];
let last = null;
const t0 = Date.now();
await page
  .goto(BASE + PATH, { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
while (Date.now() - t0 < SECONDS * 1000) {
  const snap = await page
    .evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const T = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();
      return {
        url: location.pathname,
        labels: [...document.querySelectorAll('.el-form-item__label')]
          .filter(vis)
          .map(T)
          .filter(Boolean)
          .join(','),
      };
    })
    .catch(() => null);
  const key = snap ? snap.url + '|' + snap.labels : 'null';
  if (key !== last) {
    seq.push({ ms: Date.now() - t0, ...(snap || {}) });
    last = key;
  }
  await page.waitForTimeout(400);
}
console.log(JSON.stringify({ base: BASE, path: PATH, seq }, null, 1));
await browser.close();
