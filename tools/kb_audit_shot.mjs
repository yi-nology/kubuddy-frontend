#!/usr/bin/env node
/** 审计页截图（等表格真有行再拍）。 */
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
await page.waitForTimeout(2500);

await page.goto(BASE + '/audit/event', { waitUntil: 'domcontentloaded' });
// 等表格真的出行（最多 20s）
await page
  .waitForFunction(
    () => {
      const rows = document.querySelectorAll('.vxe-body--row, .el-table__row');
      return rows.length > 0;
    },
    { timeout: 20000 },
  )
  .catch(() => console.log('WAIT_ROWS_TIMEOUT'));
await page.waitForTimeout(800);
const rows = await page.locator('.vxe-body--row, .el-table__row').count();
console.log('AUDIT_ROWS=' + rows);
await page.screenshot({ path: '/tmp/kb_final_audit.png', fullPage: false });
await browser.close();
