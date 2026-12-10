// 探针：原版 audit/event 展开态与收起态的完整控件清单（标签/类型/占位/选项/顺序）。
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
  viewport: { width: 1440, height: 900 },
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
const inventory = () =>
  page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    // 按文档顺序收集筛选区控件（form 内的 form-item + 裸控件）
    const roots = [...document.querySelectorAll('form, .advanced-filters')];
    const seen = new Set();
    const out = [];
    for (const root of roots) {
      for (const el of root.querySelectorAll(
        '.el-form-item, .el-input, .el-select, .el-date-editor, .el-radio-group',
      )) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (!vis(el)) continue;
        // 跳过嵌套重复（input 在 form-item/select 内部）
        if (
          el.classList.contains('el-input') &&
          el.closest('.el-form-item, .el-select, .el-date-editor')
        )
          continue;
        if (el.classList.contains('el-select') && el.closest('.el-form-item'))
          continue;
        const item = el.closest('.el-form-item');
        const label = item
          ? (item.querySelector('.el-form-item__label')?.innerText || '').trim()
          : '';
        const inner = el.matches('.el-form-item')
          ? el.querySelector('input, .el-select, .el-date-editor')
          : el;
        const input = inner?.matches('.el-select')
          ? inner.querySelector('input')
          : inner;
        let opts = [];
        const sel = el.matches('.el-select')
          ? el
          : el.querySelector?.('.el-select');
        if (sel) {
          opts = [...sel.querySelectorAll('.el-select-dropdown__item')]
            .map((o) => (o.innerText || '').trim())
            .slice(0, 8);
        }
        out.push({
          kind: el.classList.contains('el-form-item')
            ? 'form-item'
            : el.classList.contains('el-select')
              ? 'select'
              : el.classList.contains('el-date-editor')
                ? 'date'
                : 'input',
          label,
          ph: (input?.getAttribute('placeholder') || '').slice(0, 24),
          opts,
        });
      }
    }
    const btn = [...document.querySelectorAll('button')].find((b) =>
      /^(展开|收起|合并)$/.test((b.innerText || '').trim()),
    );
    return { toggle: btn ? btn.innerText.trim() : null, controls: out };
  });
const out = {};
out.collapsed = await inventory();
const t = page.getByRole('button', { name: /^(展开|收起|合并)$/ }).first();
if (await t.count()) {
  await t.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1200);
  out.expanded = await inventory();
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
