// 探针：原版集群列表的筛选区响应式（1920 / 1280）+ 空态 DOM。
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
  viewport: { width: 1920, height: 1080 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 150000 });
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

const snap = async () =>
  page.evaluate(() => {
    const form = document.querySelector('.table-search, form');
    const items = form
      ? [...form.querySelectorAll('.el-form-item')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })
          .map((el) =>
            (el.querySelector('.el-form-item__label')?.innerText || '').trim(),
          )
          .filter(Boolean)
      : [];
    const toggle = [...document.querySelectorAll('button')].find((b) =>
      /^(展开|合并)$/.test((b.innerText || '').trim()),
    );
    return {
      visibleItems: items,
      toggle: toggle ? toggle.innerText.trim() : null,
      formRect: form
        ? {
            w: Math.round(form.getBoundingClientRect().width),
            y: Math.round(form.getBoundingClientRect().y),
          }
        : null,
    };
  });

const out = {};
await page
  .goto(BASE + '/cluster/clusters', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(32000);
out.w1920 = await snap();
// 点展开（如果有）
const tog = page.getByRole('button', { name: /^(展开|合并)$/ }).first();
if (await tog.count()) {
  await tog.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  out.w1920_afterToggle = await snap();
  // 再点回去
  const tog2 = page.getByRole('button', { name: /^(展开|合并)$/ }).first();
  if (await tog2.count()) {
    await tog2.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
}
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(1500);
out.w1280 = await snap();
const tog3 = page.getByRole('button', { name: /^(展开|合并)$/ }).first();
if (await tog3.count()) {
  await tog3.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  out.w1280_afterToggle = await snap();
}

// 空态：筛选一个不存在的集群名
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(800);
const nameInput = page.locator('.table-search input').first();
await nameInput.fill('zzz-not-exist-zzz').catch(() => {});
await page
  .getByRole('button', { name: '查询' })
  .first()
  .click({ timeout: 5000 })
  .catch(() => {});
await page.waitForTimeout(2500);
out.empty = await page.evaluate(() => {
  const empty = document.querySelector(
    '.el-table__empty-block, .el-empty, .kb-empty',
  );
  if (!empty) return { found: false };
  return {
    found: true,
    cls: (empty.className || '').toString(),
    html: empty.outerHTML.slice(0, 900),
    text: (empty.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120),
  };
});

console.log(JSON.stringify(out, null, 1));
await browser.close();
