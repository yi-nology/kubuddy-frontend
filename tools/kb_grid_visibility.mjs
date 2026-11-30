#!/usr/bin/env node
/** 列表页「行是否真的可见」检查：行数 + 行高 + 表格体高度 + 分页总数。 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const ROUTES = [
  '/k8s/api/nodes',
  '/auth/users',
  '/auth/roles',
  '/audit/event',
  '/helm/releases/list',
  '/cluster/clusters',
];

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

const out = {};
for (const route of ROUTES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const info = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.vxe-body--row')];
    const body = document.querySelector('.vxe-body');
    const first = rows[0];
    return {
      rowCount: rows.length,
      firstRowHeight: first
        ? Math.round(first.getBoundingClientRect().height)
        : -1,
      firstRowText: first
        ? (first.textContent || '').replace(/\s+/g, ' ').slice(0, 60)
        : '',
      bodyHeight: body ? Math.round(body.getBoundingClientRect().height) : -1,
      bodyOverflow: body ? getComputedStyle(body).overflow : '',
      pagerTotal: (
        document.querySelector('.vxe-pager--total')?.textContent || ''
      ).replace(/\s+/g, ' '),
    };
  });
  out[route] = info;
  await page.screenshot({
    path: '/tmp/kb_rows_' + route.replace(/\//g, '_') + '.png',
    clip: { x: 220, y: 60, width: 1220, height: 300 },
  });
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
