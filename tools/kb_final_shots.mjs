#!/usr/bin/env node
/** 最终态截图 v2（先关掉通知浮层再拍页面）。 */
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
await page.waitForTimeout(3500);

await page.screenshot({
  path: '/tmp/kb_final_home.png',
  clip: { x: 0, y: 0, width: 1440, height: 56 },
});

await page.locator('.notice-trigger').first().click();
await page.waitForTimeout(1200);
await page.screenshot({
  path: '/tmp/kb_final_notice.png',
  clip: { x: 440, y: 0, width: 1000, height: 420 },
});
await page.mouse.click(700, 600);
await page.waitForTimeout(800);

for (const [route, file] of [
  ['/k8s/resource-map', '/tmp/kb_final_resourcemap.png'],
  ['/helm/releases/list', '/tmp/kb_final_helm.png'],
  ['/audit/event', '/tmp/kb_final_audit.png'],
]) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  await page.mouse.click(700, 600);
  await page.waitForTimeout(500);
  await page.screenshot({ path: file, fullPage: false });
}
console.log('SHOTS_OK');
await browser.close();
