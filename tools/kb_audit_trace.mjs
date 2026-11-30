#!/usr/bin/env node
/** 审计页请求序列 + 行数随时间变化。 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill('Kuboard123');
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(2000);

const reqs = [];
page.on('request', (r) => {
  if (r.url().includes('audit-event'))
    reqs.push({ t: Date.now(), url: r.url().replace(BASE, '') });
});
page.on('response', async (res) => {
  if (res.url().includes('audit-event')) {
    let body = '';
    try {
      body = (await res.text()).slice(0, 200);
    } catch {}
    const last = reqs[reqs.length - 1];
    if (last) last.status = res.status();
    if (last) last.body = body;
  }
});

await page.goto(BASE + '/audit/event', { waitUntil: 'domcontentloaded' });
const timeline = [];
for (let i = 0; i < 10; i++) {
  await page.waitForTimeout(1000);
  const rows = await page.locator('.vxe-body--row').count();
  const total = await page
    .locator('.vxe-pager--total, .el-pagination__total')
    .first()
    .innerText()
    .catch(() => '');
  timeline.push({ s: i + 1, rows, total: total.replace(/\s+/g, ' ') });
}
console.log(JSON.stringify({ reqs, timeline }, null, 2));
await browser.close();
