import { chromium } from 'playwright';

/**
 * 事件分页的确定性验证（pageSize=10 +「查看更多」）。
 *
 * 43 上同一 uid 的对象事件数最多 9 条，触不到翻页 ⇒ 用 page.route 拦截
 * 事件接口返回 25 条构造事件，验证：
 *   初始「已显示 10 条，共 25 条」+「查看更多」；
 *   点击一次 ⇒ 20 / 25；再点 ⇒ 25 / 25 且按钮消失。
 */
const BASE = process.argv[2];
const PATH_ = process.argv[3];
const EXE = process.argv[4] || '';
const SHOT = process.argv[5] || '';
const PASS = process.env.KB_PASS || '';
const TOTAL = 25;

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
await page.waitForTimeout(1200);

// 拦截事件列表请求（core v1 events，带 fieldSelector）。
await page.route('**/events?fieldSelector=*', async (route) => {
  const items = Array.from({ length: TOTAL }, (_, i) => ({
    apiVersion: 'v1',
    count: 1,
    involvedObject: { kind: 'Pod', name: 'fake' },
    kind: 'Event',
    lastTimestamp: new Date(Date.now() - i * 60_000).toISOString(),
    message: `构造事件 #${i + 1}`,
    metadata: { name: `fake-event-${i + 1}`, namespace: 'fake' },
    reason: i % 3 === 0 ? 'BackOff' : 'Scheduled',
    type: i % 3 === 0 ? 'Warning' : 'Normal',
  }));
  await route.fulfill({
    body: JSON.stringify({ apiVersion: 'v1', items, kind: 'EventList' }),
    contentType: 'application/json',
    status: 200,
  });
});

await page.goto(PATH_.startsWith('http') ? PATH_ : BASE + PATH_, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);

const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
const readCount = async () => {
  const text = norm(await page.locator('body').innerText());
  const m = text.match(/已显示 (\d+) 条，共 (\d+) 条/);
  return m ? `${m[1]}/${m[2]}` : '(未找到)';
};

console.log('[分页] 初始：', await readCount());
console.log(
  '[分页] 查看更多 按钮数：',
  await page.locator('button:has-text("查看更多")').count(),
);
if (SHOT) await page.screenshot({ path: SHOT + '-paging-1.png' });

for (const step of [1, 2]) {
  const btn = page.locator('button:has-text("查看更多")').first();
  if ((await btn.count()) === 0) {
    console.log(`[分页] 第 ${step} 次点击前按钮已消失`);
    break;
  }
  await btn.click({ timeout: 15000 });
  await page.waitForTimeout(1000);
  console.log(
    `[分页] 第 ${step} 次点击后：`,
    await readCount(),
    '| 剩余按钮数：',
    await page.locator('button:has-text("查看更多")').count(),
  );
}

// 「仅看告警」档位：构造数据里每 3 条 1 个 Warning。
await page
  .locator('.el-radio-button:has-text("仅看告警"), label:has-text("仅看告警")')
  .first()
  .click({ timeout: 15000 })
  .catch(() => {});
await page.waitForTimeout(1000);
console.log('[分页] 仅看告警：', await readCount());
if (SHOT) await page.screenshot({ path: SHOT + '-paging-2.png' });

console.log('consoleErrors:', errors.slice(0, 4));
await browser.close();
