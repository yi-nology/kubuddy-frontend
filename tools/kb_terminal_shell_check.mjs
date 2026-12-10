import { chromium } from 'playwright';

/** 验证容器块的「终端」是原版那种分裂下拉：bash / sh / cmd / powershell，且带 shell 进 URL。 */
const BASE = process.argv[2];
const PATH_ = process.argv[3];
const EXE = process.argv[4] || '';
const PASS = process.env.KB_PASS || '';

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 160));
});

await page.goto(BASE + '/login', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 30000 });
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 90000 })
  .catch(() => {});
await page.waitForTimeout(1000);

await page.goto(PATH_.startsWith('http') ? PATH_ : BASE + PATH_, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3000);

// 容器块里的「终端」按钮（文本按钮，在下拉触发器内）。
const trigger = page.locator('button:has-text("终端")').first();
console.log(
  '终端按钮数：',
  await page.locator('button:has-text("终端")').count(),
);
await trigger.click({ timeout: 15000 });
await page.waitForTimeout(800);

const items = await page
  .locator('.el-dropdown-menu:visible .el-dropdown-menu__item')
  .allInnerTexts();
console.log('下拉项：', JSON.stringify(items.map((s) => s.trim())));

// ⚠️ 不能用 :has-text("sh")：bash 也含 "sh" 子串，会误点 bash。
const sh = page
  .locator('.el-dropdown-menu:visible .el-dropdown-menu__item')
  .filter({ hasText: /^sh$/ })
  .first();
if (await sh.count()) {
  await sh.click({ timeout: 15000 });
  await page.waitForTimeout(2500);
  console.log('点击后 URL：', page.url().replace(BASE, ''));
  console.log('URL 带 shell=sh：', /[?&]shell=sh(&|$)/.test(page.url()));
  console.log('URL 带 container：', /[?&]container=/.test(page.url()));
} else {
  console.log('未找到 sh 下拉项');
}
console.log('consoleErrors:', errors.slice(0, 4));
await browser.close();
