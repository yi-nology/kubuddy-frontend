import { chromium } from 'playwright';

/** 验证「更多 → 分享」只复制链接、不跳转（原版语义）。 */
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
  permissions: ['clipboard-read', 'clipboard-write'],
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

const before = page.url();
await page
  .locator('.head__actions button:has-text("更多")')
  .first()
  .click({ timeout: 15000 });
await page.waitForTimeout(600);
await page
  .locator('.el-dropdown-menu:visible .el-dropdown-menu__item')
  .filter({ hasText: /^分享$/ })
  .first()
  .click({ timeout: 15000 });
await page.waitForTimeout(1200);

const after = page.url();
console.log('点「分享」后 URL 是否不变：', before === after);
const toast = (
  await page
    .locator('.el-message')
    .allInnerTexts()
    .catch(() => [])
)
  .join(' | ')
  .trim();
console.log('提示文案：', toast || '(无)');
// 43 是 http + IP（非安全上下文）⇒ navigator.clipboard 可能整个不存在，
// 此时页面应走「请手动复制」的降级提示，而不是谎报已复制。
const clipInfo = await page.evaluate(async () => {
  if (!navigator.clipboard) return { available: false, text: '' };
  try {
    return { available: true, text: await navigator.clipboard.readText() };
  } catch {
    return { available: true, text: '(读取被拒)' };
  }
});
console.log('navigator.clipboard 可用：', clipInfo.available);
if (clipInfo.available) {
  console.log('剪贴板是否等于当前页面 URL：', clipInfo.text === after);
  console.log('剪贴板内容：', String(clipInfo.text).slice(0, 120));
}
console.log('consoleErrors:', errors.slice(0, 4));
await browser.close();
