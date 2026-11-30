#!/usr/bin/env node
/** 关键页面的「数据级」断言：表格行数 + 失败请求。 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const ROUTES = [
  '/auth/users',
  '/auth/groups',
  '/auth/roles',
  '/audit/event',
  '/k8s/api/nodes',
  '/cluster/clusters',
  '/helm/marketplace/list',
  '/k8s/resource-map',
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
  const fails = [];
  const onRes = async (res) => {
    if (res.status() >= 400) {
      let body = '';
      try {
        body = (await res.text()).slice(0, 160);
      } catch {}
      fails.push({
        status: res.status(),
        url: res.url().replace(BASE, ''),
        body,
      });
    }
  };
  page.on('response', onRes);
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  page.off('response', onRes);
  const rowCount = await page
    .locator('.vxe-body--row, .el-table__row, tbody tr')
    .count();
  const text = await page
    .locator('body')
    .innerText()
    .catch(() => '');
  out[route] = {
    fails,
    rowCount,
    textLen: text.length,
    hasEmptyHint: /暂无数据|暂无内容|没有数据/.test(text),
    sample: text.replace(/\s+/g, ' ').slice(-160),
  };
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
