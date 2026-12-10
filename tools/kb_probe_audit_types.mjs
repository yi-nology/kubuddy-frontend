// 探针：原版 audit/event 15 项的控件类型 / 占位 / 下拉选项。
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
// 展开
const t = page.getByRole('button', { name: /^(展开|收起|合并)$/ }).first();
if (await t.count()) {
  await t.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1200);
}
const items = await page.evaluate(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const T = (el) =>
    (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  return [...document.querySelectorAll('.el-form-item')]
    .filter(vis)
    .map((fi) => {
      const label = (
        fi.querySelector('.el-form-item__label')?.innerText || ''
      ).trim();
      const inner = fi.querySelector(
        '.el-select, .el-date-editor, .el-input, .el-radio-group, .el-switch',
      );
      let type = 'none';
      if (inner) {
        if (inner.classList.contains('el-select')) type = 'select';
        else if (inner.classList.contains('el-date-editor')) type = 'date';
        else if (inner.classList.contains('el-radio-group')) type = 'radio';
        else if (inner.classList.contains('el-switch')) type = 'switch';
        else type = 'input';
      }
      const ph = (
        inner?.querySelector('input')?.getAttribute('placeholder') ||
        inner?.getAttribute('placeholder') ||
        ''
      ).slice(0, 30);
      const selected = inner?.classList.contains('el-select')
        ? T(
            inner.querySelector(
              '.el-select__placeholder, .el-select__selected-item',
            ) || inner,
          ).slice(0, 30)
        : '';
      return { label, type, ph, selected };
    });
});
// 逐个点开 select 读选项
const withOpts = [];
for (const it of items) {
  const rec = { ...it, opts: [] };
  if (it.type === 'select') {
    try {
      const fi = page
        .locator('.el-form-item', {
          has: page.locator(`.el-form-item__label:text-is("${it.label}")`),
        })
        .first();
      await fi.locator('.el-select').first().click({ timeout: 4000 });
      await page.waitForTimeout(500);
      rec.opts = await page.evaluate(() =>
        [...document.querySelectorAll('.el-select-dropdown__item')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })
          .map((e) => (e.innerText || '').trim())
          .slice(0, 12),
      );
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    } catch (e) {
      rec.opts = ['<click-fail>'];
    }
  }
  withOpts.push(rec);
}
console.log(JSON.stringify(withOpts, null, 1));
await browser.close();
