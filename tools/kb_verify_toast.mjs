import { chromium } from 'playwright';
const B = process.argv[2];
const PATH = process.argv[3];
const b = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const c = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const p = await c.newPage();
await p.goto(B + '/login', { waitUntil: 'domcontentloaded' });
await p.locator('input[type=password]').first().waitFor({ state: 'visible' });
await p.waitForTimeout(1200);
await p
  .locator('input[type=text], input:not([type])')
  .first()
  .fill(process.env.KB_USER || 'admin');
await p.locator('input[type=password]').first().fill(process.env.KB_PASS);
await p
  .locator('button[type=submit], button:has-text("登录")')
  .first()
  .click()
  .catch(() => {});
await p
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await p.waitForTimeout(2500);
const toasts = [];
p.on('console', (m) => {
  if (m.type() === 'error')
    toasts.push('console: ' + (m.text() || '').slice(0, 90));
});
await p.goto(B + PATH, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(3000);
// 每 500ms 采样一次 el-message（默认 3s 消失，采样才能抓到）
for (let i = 0; i < 20; i++) {
  const msgs = await p.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.el-message, .el-notification, [class*="message"]',
      ),
    ]
      .filter((x) => x.getClientRects().length > 0)
      .map((x) => (x.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean),
  );
  for (const m of msgs)
    if (!toasts.includes('toast: ' + m)) toasts.push('toast: ' + m);
  await p.waitForTimeout(500);
}
console.log('=== ' + PATH + ' ===');
console.log('  抓到提示/错误 ' + toasts.length + ' 条:');
for (const t of toasts.slice(0, 6)) console.log('    ' + t.slice(0, 130));
if (!toasts.length) console.log('    (无)');
await b.close();
