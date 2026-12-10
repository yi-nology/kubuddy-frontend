// 调试探针：filter-card 宽度 / 每个 form-item 的 inline display / 收起是否生效。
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
await page
  .goto(BASE + '/auth/users', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(14000);
const out = await page.evaluate(() => {
  const card = document.querySelector('.filter-card');
  const items = card
    ? [...card.querySelectorAll('.el-form-item')].map((el) => ({
        label: (
          el.querySelector('.el-form-item__label')?.innerText || ''
        ).trim(),
        display: el.style.display || '(none)',
        visible: (() => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })(),
      }))
    : [];
  return {
    cardFound: !!card,
    cardWidth: card ? card.clientWidth : -1,
    itemCount: items.length,
    items,
    allLabels: [...document.querySelectorAll('.el-form-item__label')]
      .map((l) => (l.innerText || '').trim())
      .filter(Boolean),
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
