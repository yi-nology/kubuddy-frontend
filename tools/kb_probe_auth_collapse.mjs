// 探针：原版 auth/audit 筛选区的响应式行为 + 展开态文案。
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
const snap = () =>
  page.evaluate(() => {
    const forms = [
      ...document.querySelectorAll('form, .filter-card, .table-search'),
    ];
    const labels = new Set();
    for (const f of forms) {
      for (const l of f.querySelectorAll('.el-form-item__label')) {
        const t = (l.innerText || '').trim();
        const r = l.getBoundingClientRect();
        if (t && r.width > 0 && r.height > 0) labels.add(t);
      }
    }
    const btn = [...document.querySelectorAll('button')].find((b) =>
      /^(展开|收起|合并)$/.test((b.innerText || '').trim()),
    );
    return { labels: [...labels], toggle: btn ? btn.innerText.trim() : null };
  });
const out = {};
await page
  .goto(BASE + '/auth/users', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(15000);
out.users_1440 = await snap();
const t1 = page.getByRole('button', { name: /^(展开|收起|合并)$/ }).first();
if (await t1.count()) {
  await t1.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(900);
  out.users_1440_expanded = await snap();
}
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(1500);
out.users_1920 = await snap();
await page
  .goto(BASE + '/audit/event', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(15000);
out.audit_1440 = await snap();
const t2 = page.getByRole('button', { name: /^(展开|收起|合并)$/ }).first();
if (await t2.count()) {
  await t2.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(900);
  out.audit_1440_expanded = await snap();
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
