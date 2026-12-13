#!/usr/bin/env node
/** 复刻侧：在页面里直接调 vxe 实例的取数据 API（借 window 暴露）。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const P = arg('path', '/k8s/api/configmaps');
const QUERY = arg('query', '');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
for (let i = 0; i < 6; i++) {
  const ok = await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (ok) break;
  await page.waitForTimeout(2000);
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
}
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2000);
await page.goto(
  BASE + P + '?clusterId=' + CLUSTER + (QUERY ? '&' + QUERY : ''),
  { waitUntil: 'domcontentloaded', timeout: 120000 },
);
await page.waitForTimeout(7000);

const d = await page.evaluate(() => {
  // 从 Vue 组件树里找 gridApi（vben 的 api 实例挂在组件的 provide/props 上）
  const results = [];
  const walk = (node, depth) => {
    if (!node || depth > 40) return;
    if (node.__vueParentComponent) {
      const pc = node.__vueParentComponent;
      const api = pc.props?.api || pc.proxy?.$?.api;
      if (api && typeof api.getGridOptions === 'function') {
        const grid = api.grid;
        if (grid) {
          const tryGet = (fn) => {
            try {
              const r = fn();
              return Array.isArray(r) ? r.length : typeof r;
            } catch (e) {
              return 'ERR:' + String(e).slice(0, 40);
            }
          };
          results.push({
            getTableData: tryGet(() => grid.getTableData?.()),
            getFullData: tryGet(() => grid.getFullData?.()),
            getData: tryGet(() => grid.getData?.()),
            optsData: tryGet(() => grid.getOptions?.()?.data),
            visibleData: tryGet(() => grid.visibleData),
          });
        }
      }
      walk(pc.proxy?.$?.subTree?.el, depth + 1);
    }
    for (const c of node.children ?? []) walk(c, depth + 1);
  };
  walk(document.body, 0);
  return results.slice(0, 3);
});
console.log(JSON.stringify(d, null, 1));
await browser.close();
