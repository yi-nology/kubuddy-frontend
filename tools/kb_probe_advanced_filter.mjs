// 探针：原版资源页筛选区的默认状态 + 点「展开」后多出什么。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATHS = (arg('paths', '/k8s/api/nodes') || '').split(',');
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
const labels = () =>
  page.evaluate(() => {
    const forms = [
      ...document.querySelectorAll('form, .table-search, .kb-search-form'),
    ];
    const out = new Set();
    for (const f of forms) {
      for (const l of f.querySelectorAll('label, .el-form-item__label')) {
        const t = (l.innerText || '').trim();
        if (t) out.add(t);
      }
    }
    return [...out];
  });
const out = {};
for (const p of PATHS) {
  await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(22000);
  const before = await labels();
  const btn = page.getByRole('button', { name: /展开|合并/ }).first();
  const had = await btn.count();
  if (had) {
    await btn.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1500);
  }
  const after = await labels();
  out[p] = { before, toggle: had > 0, after };
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
