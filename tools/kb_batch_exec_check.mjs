import { chromium } from 'playwright';

const BASE = process.argv[2];
const URL_ = process.argv[3];
const PASS = process.env.KB_PASS || '';
const EXE = process.argv[4] || '';
const SHOT = process.argv[5] || '';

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
  if (m.type() === 'error') errors.push(m.text().slice(0, 200));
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

await page.goto(URL_.startsWith('http') ? URL_ : BASE + URL_, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);

const btn = page.locator('button:has-text("批量执行")').first();
const count = await btn.count();
console.log('批量执行按钮数：', count);
if (count > 0) {
  await btn.click({ timeout: 20000 });
  await page.waitForTimeout(2500);
  const dialog = page.locator('.el-dialog:visible').first();
  const text = await dialog.innerText().catch(() => '(无弹窗)');
  console.log('--- 弹窗文本 ---');
  console.log(text.slice(0, 1500));
  if (SHOT) await page.screenshot({ path: SHOT, fullPage: false });

  // 跑一条只读命令，验证 WebSocket exec 链路。
  const cmd = process.env.KB_CMD || 'echo kubuddy-batch-exec-ok';
  const input = page.locator('.el-dialog:visible textarea').first();
  if (await input.count()) {
    await input.fill(cmd);
    await page
      .locator('.el-dialog:visible button:has-text("运行")')
      .first()
      .click({ timeout: 20000 });
    await page.waitForTimeout(6000);
    const out = await page
      .locator('.el-dialog:visible')
      .first()
      .innerText()
      .catch(() => '(无输出)');
    console.log('--- 执行结果 ---');
    console.log(out.slice(0, 1800));
    const reasons = await page
      .locator('.el-dialog:visible .batch-exec__reason')
      .allInnerTexts()
      .catch(() => []);
    const outputs = await page
      .locator('.el-dialog:visible .batch-exec__output')
      .allInnerTexts()
      .catch(() => []);
    console.log('reasons:', JSON.stringify(reasons));
    console.log('outputs:', JSON.stringify(outputs).slice(0, 800));
    if (SHOT) await page.screenshot({ path: SHOT.replace('.png', '-run.png') });
  }
}
console.log('consoleErrors:', errors.slice(0, 5));
await browser.close();
