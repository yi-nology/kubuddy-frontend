import { chromium } from 'playwright';

const BASE = process.argv[2];
const PATH_ = process.argv[3];
const EXE = process.argv[4] || '';
const PASS = process.env.KB_PASS || '';

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const page = await (
  await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
  })
).newPage();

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
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
for (const wait of [2000, 3000, 5000, 8000]) {
  await page.waitForTimeout(wait === 2000 ? 2000 : wait - 2000);
  const text = norm(await page.locator('body').innerText());
  const all = [...text.matchAll(/已显示 (\d+) 条，共 (\d+) 条/g)].map(
    (m) => `${m[1]}/${m[2]}`,
  );
  console.log(`t=${wait}ms 全部事件计数：`, JSON.stringify(all));
}
await browser.close();
