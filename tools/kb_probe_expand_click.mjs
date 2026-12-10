// 探针：原版资源页点「展开」到底展开了什么（DOM 差异）。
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
  .goto(BASE + '/k8s/apps/deployments', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(22000);
const before = await page.evaluate(() => {
  const els = [...document.querySelectorAll('main *')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  return els.map((e) => (e.className || '').toString()).filter(Boolean);
});
const btn = page.getByRole('button', { name: '展开' }).first();
const has = await btn.count();
let after = [];
if (has) {
  await btn.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2000);
  after = await page.evaluate(() => {
    const els = [...document.querySelectorAll('main *')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    return els.map((e) => (e.className || '').toString()).filter(Boolean);
  });
}
const setB = new Set(before);
const added = [...new Set(after.filter((x) => !setB.has(x)))];
const setA = new Set(after);
const removed = [...new Set(before.filter((x) => !setA.has(x)))];
console.log(
  JSON.stringify(
    { has, added: added.slice(0, 25), removed: removed.slice(0, 15) },
    null,
    1,
  ),
);
await browser.close();
