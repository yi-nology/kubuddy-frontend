// 探针：auth/users + audit/event 在 1440 视口的全部可见筛选控件清单。
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATHS = arg('paths', '/auth/users,/audit/event').split(',');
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
  .waitFor({ state: 'visible', timeout: 90000 });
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
const out = {};
for (const p of PATHS) {
  await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(15000);
  out[p] = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const labels = [...document.querySelectorAll('.el-form-item__label')]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    const controls = [
      ...document.querySelectorAll('input, .el-select, .el-date-editor'),
    ]
      .filter(vis)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        ph: (el.getAttribute('placeholder') || '').slice(0, 20),
        inItem: !!el.closest('.el-form-item'),
        cls: (el.className || '').toString().split(' ').slice(0, 2).join('.'),
      }));
    const btn = [...document.querySelectorAll('button')].find((b) =>
      /^(展开|收起|合并)$/.test((b.innerText || '').trim()),
    );
    return { labels, controls, toggle: btn ? btn.innerText.trim() : null };
  });
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
