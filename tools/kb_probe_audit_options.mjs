// 探针 v2：按 form-item 序号逐个点开 select，读取下拉选项。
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
const t = page.getByRole('button', { name: /^(展开|收起|合并)$/ }).first();
if (await t.count()) {
  await t.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1200);
}
const meta = await page.evaluate(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  return [...document.querySelectorAll('.el-form-item')]
    .filter(vis)
    .map((fi, idx) => ({
      idx,
      label: (fi.querySelector('.el-form-item__label')?.innerText || '').trim(),
      isSelect: !!fi.querySelector('.el-select'),
    }));
});
const out = [];
for (const m of meta) {
  const rec = { label: m.label, opts: [] };
  if (m.isSelect) {
    try {
      await page
        .locator('.el-form-item:visible')
        .nth(m.idx)
        .locator('.el-select')
        .first()
        .click({ timeout: 5000 });
      await page.waitForTimeout(700);
      rec.opts = await page.evaluate(() =>
        [...document.querySelectorAll('.el-select-dropdown__item')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })
          .map((e) => (e.innerText || '').trim())
          .slice(0, 15),
      );
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    } catch (e) {
      rec.opts = ['ERR ' + String(e).slice(0, 60)];
    }
  }
  out.push(rec);
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
