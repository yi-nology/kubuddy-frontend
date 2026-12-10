import { chromium } from 'playwright';

/**
 * 「查看事件」与「展开或收起元信息」的活体验证。
 *
 * 需要一个**有异常条件**的工作负载（发布进度条才会出现「查看事件」）；
 * fuxi/fuxi-artifact 是 0/1（MinimumReplicasUnavailable）。
 */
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
await page.waitForTimeout(3500);

// ---- 1) 「查看事件」 ----
const btn = page.locator('button:has-text("查看事件")').first();
const n = await btn.count();
console.log('URL：', page.url());
console.log('查看事件按钮数：', n);
if (n > 0) {
  const beforeScroll = await page.evaluate(() => window.scrollY);
  const eventsTopBefore = await page.evaluate(() => {
    const el = document.querySelector('.events');
    return el ? Math.round(el.getBoundingClientRect().top) : null;
  });
  await btn.click({ timeout: 15000 });
  await page.waitForTimeout(1500);
  const afterScroll = await page.evaluate(() => window.scrollY);
  const eventsTopAfter = await page.evaluate(() => {
    const el = document.querySelector('.events');
    return el ? Math.round(el.getBoundingClientRect().top) : null;
  });
  console.log('滚动位置 前/后：', beforeScroll, '/', afterScroll);
  console.log(
    '事件区相对视口 top 前/后：',
    eventsTopBefore,
    '/',
    eventsTopAfter,
  );
  console.log(
    '事件区是否进入视口（|top| < 200）：',
    eventsTopAfter !== null && Math.abs(eventsTopAfter) < 200,
  );
}

// ---- 2) 「更多 → 展开或收起元信息」 ----
const beforeRows = await page
  .locator('.el-descriptions__label')
  .allInnerTexts();
const hasCluster = beforeRows.some((t) => t.trim() === '集群');
// 原版头部动作不在 .head__actions 容器里 ⇒ 用通用选择器。
const moreBtn = page
  .locator('button')
  .filter({ hasText: /^更多/ })
  .first();
if ((await moreBtn.count()) === 0) {
  console.log('未找到「更多」按钮，跳过元信息折叠检查');
  console.log('consoleErrors:', errors.slice(0, 4));
  await browser.close();
  process.exit(0);
}
await moreBtn.click({ timeout: 15000 });
await page.waitForTimeout(700);
await page
  .locator('.el-dropdown-menu:visible .el-dropdown-menu__item')
  .filter({ hasText: /展开或收起元信息/ })
  .first()
  .click({ timeout: 15000 });
await page.waitForTimeout(900);
const afterRows = await page.locator('.el-descriptions__label').allInnerTexts();
const hasClusterAfter = afterRows.some((t) => t.trim() === '集群');
console.log(
  '收起前有「集群」行：',
  hasCluster,
  '｜收起后有：',
  hasClusterAfter,
);
console.log('元信息收起生效：', hasCluster && !hasClusterAfter);
console.log(
  '收起后仍有「更多细节」按钮：',
  (await page.locator('button:has-text("更多细节")').count()) > 0,
);

console.log('consoleErrors:', errors.slice(0, 4));
await browser.close();
