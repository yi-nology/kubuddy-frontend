// 集群列表页探针：不同视口下的列集 + 工具条圆钮 + 列设置抽屉。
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
  .goto(BASE + '/cluster/clusters', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(20000);

const snap = () =>
  page.evaluate(() => {
    const clone =
      '.vxe-table--fixed-left-wrapper, .vxe-table--fixed-right-wrapper';
    const th = [...document.querySelectorAll('th')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !el.closest(clone);
      })
      .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const circles = [
      ...document.querySelectorAll(
        'button.el-button.is-circle, .el-button.is-circle',
      ),
    ]
      .map(
        (b) =>
          b.querySelector('svg, i')?.getAttribute('class') ||
          b.innerText.trim(),
      )
      .filter(Boolean);
    return {
      headers: [...new Set(th)],
      circles: circles.length,
      drawButtons: circles.length,
    };
  });

const out = {};
out.w1440 = await snap();
await page.setViewportSize({ width: 1600, height: 900 });
await page.waitForTimeout(2500);
out.w1600 = await snap();

// 列设置抽屉：点第 2 个圆钮（列设置）
const drawerOpened = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button.el-button.is-circle')];
  const target = btns[1];
  if (!target) return false;
  target.click();
  return true;
});
await page.waitForTimeout(1500);
out.drawer = {
  clicked: drawerOpened,
  visible: await page.evaluate(() => {
    const d = document.querySelector('.el-drawer');
    if (!d) return false;
    const r = d.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }),
  title: await page.evaluate(() => {
    const t = document.querySelector('.el-drawer__title, .el-drawer__header');
    return t ? (t.innerText || '').trim() : '';
  }),
  items: await page.evaluate(() => {
    const d = document.querySelector('.el-drawer');
    if (!d) return [];
    return [...d.querySelectorAll('.el-checkbox__label, label')]
      .map((l) => (l.innerText || '').trim())
      .filter(Boolean);
  }),
};
console.log(JSON.stringify(out, null, 1));
await browser.close();
