import { chromium } from 'playwright';
const B = process.argv[2];
const PATH = process.argv[3] || '/k8s/api/configmaps';
const b = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const c = await b.newContext({
  viewport: { width: 1700, height: 1100 },
  locale: 'zh-CN',
  acceptDownloads: true,
});
const p = await c.newPage();
const reqs = [];
p.on('response', async (r) => {
  if (/export|csv/i.test(r.url()))
    reqs.push(
      r.status() +
        ' ' +
        decodeURIComponent(r.url().replace(B, '')).slice(0, 130),
    );
});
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
await p.goto(B + PATH, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(7000);

const btn = p
  .locator('button:has-text("导出"), .el-button:has-text("导出")')
  .first();
console.log(
  '导出按钮数: ' +
    (await p
      .locator('button:has-text("导出"), .el-button:has-text("导出")')
      .count()),
);
await btn
  .click({ timeout: 15000 })
  .catch((e) => console.log('点击失败: ' + String(e.message).slice(0, 90)));
await p.waitForTimeout(3000);

const dom = await p.evaluate(() => {
  const dlgs = [
    ...document.querySelectorAll('.el-dialog, [role="dialog"], .el-drawer'),
  ]
    .filter((d) => d.getClientRects().length > 0)
    .map((d) => ({
      text: (d.innerText || '').replace(/\s+/g, ' ').slice(0, 220),
      buttons: [...d.querySelectorAll('button')]
        .map((x) => (x.innerText || '').trim())
        .filter(Boolean),
    }));
  return {
    dlgs,
    bodyTail: (document.body.innerText || '').replace(/\s+/g, ' ').slice(-160),
  };
});
console.log('可见弹层: ' + dom.dlgs.length);
for (const d of dom.dlgs) {
  console.log('  文本: ' + d.text);
  console.log('  按钮: ' + d.buttons.join(' | '));
}
console.log('导出相关请求: ' + reqs.length);
for (const r of reqs.slice(0, 5)) console.log('  ' + r);
await b.close();
