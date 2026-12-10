// 探针：原版 audit/event 中**不在 form-item 内**的裸控件（收起/展开两态）。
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
  .waitFor({ state: 'visible', timeout: 150000 });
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
await page.waitForTimeout(4000);
await page
  .goto(BASE + '/audit/event', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(32000);
const bare = () =>
  page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const out = [];
    for (const el of document.querySelectorAll(
      '.el-select, .el-input, .el-date-editor',
    )) {
      if (!vis(el)) continue;
      if (el.closest('.el-form-item')) continue;
      const input = el.matches('.el-input') ? el : el.querySelector('input');
      out.push({
        kind: el.classList.contains('el-select')
          ? 'select'
          : el.classList.contains('el-date-editor')
            ? 'date'
            : 'input',
        ph: (input?.getAttribute('placeholder') || '').slice(0, 30),
        selected: el.classList.contains('el-select')
          ? T(
              el.querySelector(
                '.el-select__placeholder, .el-select__selected-item',
              ) || el,
            ).slice(0, 30)
          : '',
        y: Math.round(el.getBoundingClientRect().y),
        x: Math.round(el.getBoundingClientRect().x),
        html: el.outerHTML.slice(0, 180),
      });
    }
    const radios = [...document.querySelectorAll('.el-radio-button, .el-radio')]
      .filter(vis)
      .map((r) => ({
        text: T(r).slice(0, 12),
        y: Math.round(r.getBoundingClientRect().y),
        x: Math.round(r.getBoundingClientRect().x),
      }));
    return { bare: out, radios };
  });
const out = {};
out.collapsed = await bare();
const t = page.getByRole('button', { name: /^(展开|收起|合并)$/ }).first();
if (await t.count()) {
  await t.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1200);
}
out.expanded = await bare();
console.log(JSON.stringify(out, null, 1));
await browser.close();
