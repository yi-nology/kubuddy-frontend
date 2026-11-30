#!/usr/bin/env node
/** 最终态截图（第五轮）：含分页器总数、审计页真实内容。 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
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
await page.waitForTimeout(3500);

await page.screenshot({
  path: '/tmp/kb_v5_home.png',
  clip: { x: 0, y: 0, width: 1600, height: 60 },
});

// 通知浮层
await page
  .locator('.notice-trigger')
  .first()
  .click()
  .catch(() => {});
await page.waitForTimeout(1200);
await page.screenshot({
  path: '/tmp/kb_v5_notice.png',
  clip: { x: 500, y: 0, width: 1100, height: 430 },
});
await page.mouse.click(760, 700);
await page.waitForTimeout(800);

const shots = [
  ['/audit/event', '/tmp/kb_v5_audit.png'],
  ['/k8s/api/pods', '/tmp/kb_v5_pods.png'],
  ['/auth/users', '/tmp/kb_v5_users.png'],
  ['/k8s/resource-map', '/tmp/kb_v5_resourcemap.png'],
  ['/helm/releases/list', '/tmp/kb_v5_helm.png'],
];
for (const [route, file] of shots) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  await page.mouse.click(760, 700);
  await page.waitForTimeout(600);
  await page.screenshot({ path: file, fullPage: false });
  const pager = await page
    .locator('.vxe-pager--total')
    .first()
    .innerText()
    .catch(() => '');
  const rows = await page.locator('.vxe-body--row').count();
  console.log(`${route} => rows=${rows} pager="${pager}"`);
}
console.log('SHOTS_OK');
await browser.close();
