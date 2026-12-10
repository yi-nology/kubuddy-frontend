// 探针：原版资源页筛选区**默认可见**的控件清单（含 el-select / switch / datepicker）。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATHS = (arg('paths', '/k8s/apps/deployments') || '').split(',');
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
await page.waitForTimeout(1500);
const controls = () =>
  page.evaluate(() => {
    const forms = [
      ...document.querySelectorAll('form, .table-search, .kb-search-form'),
    ];
    const out = [];
    for (const f of forms) {
      for (const item of f.querySelectorAll('.el-form-item')) {
        const label = (
          item.querySelector('.el-form-item__label')?.innerText || ''
        ).trim();
        const kinds = [];
        if (item.querySelector('.el-select')) kinds.push('select');
        if (item.querySelector('.el-date-editor, .el-date-range-editor'))
          kinds.push('date');
        if (item.querySelector('.el-switch')) kinds.push('switch');
        if (item.querySelector('input[type="text"]')) kinds.push('input');
        const r = item.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        out.push({ label, kinds: kinds.join('+') });
      }
    }
    return out;
  });
const out = {};
for (const p of PATHS) {
  await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(22000);
  out[p] = { before: await controls() };
  const btn = page.getByRole('button', { name: '展开' }).first();
  if (await btn.count()) {
    await btn.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1800);
    out[p].after = await controls();
  }
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
