// 复验探针：auth 三页 + audit 的默认筛选态（1440）与 users 的响应式（1920）。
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
await page.waitForTimeout(4000);
const snap = () =>
  page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const labels = [...document.querySelectorAll('.el-form-item__label')]
      .filter(vis)
      .map((l) => (l.innerText || '').trim())
      .filter(Boolean);
    const btn = [...document.querySelectorAll('button')].find((b) =>
      /^(展开|收起|合并)$/.test((b.innerText || '').trim()),
    );
    return { labels, toggle: btn ? btn.innerText.trim() : null };
  });
const out = {};
for (const p of [
  '/auth/users',
  '/auth/groups',
  '/auth/roles',
  '/audit/event',
]) {
  await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(32000);
  out[p + '@1440'] = await snap();
}
// users 的响应式：切 1920（默认仍收起，N 应变 3）
await page
  .goto(BASE + '/auth/users', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(32000);
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(4000);
out['users@1920-collapsed'] = await snap();
const t = page.getByRole('button', { name: /^(展开|收起|合并)$/ }).first();
if (await t.count()) {
  await t.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(900);
  out['users@1920-expanded'] = await snap();
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
