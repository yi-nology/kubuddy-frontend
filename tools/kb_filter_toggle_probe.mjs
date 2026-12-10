// 聚焦探针：筛选区「展开/合并」开关的真实行为。
// 记录：全部 el-form-item（含隐藏）的标签 + 可见性 + 开关文案，按钮点击前后各采一次。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const WIDTH = Number(arg('width', '1440'));
const PATH = arg('path', '/k8s/api/namespaces');

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: WIDTH, height: 900 },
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
async function fillStable(selector, value, label) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(selector).first();
    await loc.waitFor({ state: 'visible', timeout: 150000 });
    await loc.fill(value).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === value) return;
  }
  throw new Error(label + ' 填充失败');
}
for (let round = 1; round <= 5; round++) {
  await fillStable('input[type="text"], input:not([type])', 'admin', '用户名');
  await fillStable('input[type="password"]', PASS, '密码');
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

const snap = () =>
  page.evaluate(() => {
    const T = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();
    const items = [...document.querySelectorAll('.el-form-item')].map((el) => {
      const r = el.getBoundingClientRect();
      const label = el.querySelector('.el-form-item__label');
      return {
        label: label ? T(label) : T(el),
        w: Math.round(r.width),
        h: Math.round(r.height),
        visible: r.width > 0 && r.height > 0,
        display: getComputedStyle(el).display,
        parent: el.parentElement ? el.parentElement.className.slice(0, 60) : '',
      };
    });
    const tg = document.querySelector('.search-isOpen');
    return {
      toggle: tg ? T(tg) : null,
      toggleVisible: tg
        ? (() => {
            const r = tg.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })()
        : false,
      items,
      formParent: (() => {
        const f = document.querySelector('.el-form');
        return f && f.parentElement
          ? f.parentElement.className.slice(0, 80)
          : null;
      })(),
    };
  });

await page
  .goto(BASE + PATH, { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
const t0 = Date.now();
while (Date.now() - t0 < 60000) {
  const has = await page
    .evaluate(() => !!document.querySelector('.el-form-item'))
    .catch(() => false);
  if (has) break;
  await page.waitForTimeout(1500);
}
await page.waitForTimeout(2000);

const before = await snap();
const btn = page.locator('.search-isOpen').first();
let clicked = false;
if ((await btn.count()) && (await btn.isVisible().catch(() => false))) {
  await btn
    .click({ timeout: 15000 })
    .catch((e) => console.error('[click-err]', String(e).slice(0, 120)));
  clicked = true;
}
await page.waitForTimeout(3000);
const after = await snap();
console.log(
  JSON.stringify(
    { base: BASE, path: PATH, width: WIDTH, clicked, before, after },
    null,
    1,
  ),
);
await browser.close();
