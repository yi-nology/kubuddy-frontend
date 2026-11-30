#!/usr/bin/env node
/** 顶栏截图（视觉取证）。 */
import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.argv.includes('--base')
  ? process.argv[process.argv.indexOf('--base') + 1]
  : 'http://127.0.0.1:19090';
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
  path: '/tmp/kb_header.png',
  clip: { x: 0, y: 0, width: 1440, height: 56 },
});
await page.locator('.cluster-picker').first().click();
await page.waitForTimeout(900);
await page.screenshot({
  path: '/tmp/kb_picker_open.png',
  clip: { x: 0, y: 0, width: 720, height: 320 },
});
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.locator('.notice-trigger').first().click();
await page.waitForTimeout(1000);
await page.screenshot({
  path: '/tmp/kb_notice_open.png',
  clip: { x: 440, y: 0, width: 1000, height: 460 },
});
console.log('SHOTS_OK');
await browser.close();
