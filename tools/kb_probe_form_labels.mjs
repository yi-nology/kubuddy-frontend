// 原版对照探针：节点页的筛选表单标签与工具条按钮。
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
  .goto(BASE + '/k8s/api/nodes', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(45000);
const out = await page.evaluate(() => {
  const form = document.querySelector('.table-search, .kb-search-form, form');
  const labels = form
    ? [...form.querySelectorAll('label, .el-form-item__label')]
        .map((l) => (l.innerText || '').trim())
        .filter(Boolean)
    : [];
  const buttons = [...document.querySelectorAll('button, .el-button')]
    .map((b) => (b.innerText || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return {
    formLabels: [...new Set(labels)],
    toolbar: [...new Set(buttons)].slice(0, 12),
    hasBatchLabel: buttons.some((b) => b.includes('批量打标签')),
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
