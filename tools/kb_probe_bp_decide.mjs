// 决定性探针：原版 auth/users 在 1600 / 1920 视口的收起项数（钉死 xl 断点）。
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
  viewport: { width: 1900, height: 1000 },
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
    const card = document.querySelector('.table-search, .filter-card, form');
    return {
      labels,
      toggle: btn ? btn.innerText.trim() : null,
      cardW: card ? Math.round(card.getBoundingClientRect().width) : -1,
      win: window.innerWidth,
    };
  });
const out = {};
await page
  .goto(BASE + '/auth/users', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(14000);
out.auth_1900 = await snap();
console.log(JSON.stringify(out, null, 1));
await browser.close();
