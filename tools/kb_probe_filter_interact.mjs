// 交互探针：复刻侧节点页「添加筛选」能否真正过滤（点开 → 选标签 → 填键值 → 应用 → 看行数）。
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
await page.waitForTimeout(30000);
const steps = [];
const rowCount = async () =>
  page.evaluate(() => {
    const sels = '.vxe-body--row, .el-table__row';
    const all = [...document.querySelectorAll(sels)].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const clone =
      '.vxe-table--fixed-left-wrapper, .vxe-table--fixed-right-wrapper';
    return all.filter((el) => !el.closest(clone)).length;
  });
steps.push({ step: '初始行数', rows: await rowCount() });
steps.push({
  step: '计数文案',
  text: await page.locator('.kb-filter-bar__count').first().innerText(),
});
await page
  .getByRole('button', { name: '添加筛选' })
  .first()
  .click({ timeout: 10000 });
await page.waitForTimeout(800);
steps.push({
  step: '下拉项',
  items: await page.locator('.el-dropdown-menu__item:visible').allInnerTexts(),
});
await page.getByText('标签', { exact: true }).last().click({ timeout: 10000 });
await page.waitForTimeout(800);
await page
  .locator('.kb-filter-key input')
  .first()
  .fill('kubernetes.io/hostname');
await page.locator('.kb-filter-value input').first().fill('rpi5-022');
await page
  .getByRole('button', { name: '应用' })
  .first()
  .click({ timeout: 10000 });
await page.waitForTimeout(1500);
steps.push({ step: '应用后行数', rows: await rowCount() });
steps.push({
  step: '条件标签',
  chips: await page.locator('.kb-filter-bar__tag').allInnerTexts(),
});
steps.push({
  step: '计数文案',
  text: await page.locator('.kb-filter-bar__count').first().innerText(),
});
steps.push({
  step: '行内容',
  names: await page.locator('.kb-object-name').allInnerTexts(),
});
console.log(JSON.stringify(steps, null, 1));
await browser.close();
