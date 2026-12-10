// 探针：对比两侧资源页筛选卡的可见文本与控件数。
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
const out = {};
for (const p of PATHS) {
  await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(22000);
  out[p] = await page.evaluate(() => {
    const card = document.querySelector(
      '.table-search, .kb-search-form, .cluster-filter',
    );
    const root =
      card?.closest('div')?.parentElement ?? document.querySelector('main');
    const text = (card?.innerText || '').replace(/\s+/g, ' ').trim();
    const visibleControls = [
      ...(root?.querySelectorAll(
        'input, .el-select, .el-date-editor, .el-switch',
      ) ?? []),
    ].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }).length;
    const buttons = [...(root?.querySelectorAll('button') ?? [])]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((b) => (b.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    return {
      text: text.slice(0, 200),
      visibleControls,
      buttons: buttons.slice(0, 10),
    };
  });
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
