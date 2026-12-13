#!/usr/bin/env node
/** 现网复刻首屏：拦截 cluster-cache list 请求看 clusterIdNamespaces 形态 + 树节点数。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id', '');
const P = arg('path', '/k8s/api/pods');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const listReqs = [];
page.on('request', (r) => {
  const u = new URL(r.url());
  if (
    /\/cluster-cache\?/.test(r.url()) &&
    u.searchParams.get('resource') === 'pods'
  )
    listReqs.push(u.search.slice(0, 260));
});
let treeItems = null;
page.on('response', async (r) => {
  if (
    /cluster-namespace-tree|namespaces/.test(r.url()) &&
    /api\/v1\/namespaces/.test(r.url())
  ) {
    try {
      const j = JSON.parse(await r.text());
      const items = j?.items ?? [];
      treeItems = items.slice(0, 3).map((x) => x?.metadata?.name);
    } catch {}
  }
});

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(1500);
await page.evaluate(() =>
  document
    .querySelectorAll('.el-notification, .el-message')
    .forEach((e) => e.remove()),
);

await page.goto(BASE + P + '?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(6000);
await page
  .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(2500);

console.log('list requests:', JSON.stringify(listReqs.slice(0, 3), null, 1));
console.log(
  'treeItems:',
  treeItems
    ? JSON.stringify(
        treeItems.map((t) => ({
          id: t.id,
          name: t.name,
          kids: (t.children || []).length,
        })),
      )
    : 'NONE',
);
const dom = await page.evaluate(() => {
  const t = document.querySelector('.el-tree');
  if (!t) return null;
  return {
    nodes: t.querySelectorAll('.el-tree-node').length,
    text: (t.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 200),
  };
});
console.log('tree DOM:', JSON.stringify(dom));
const rows = await page.evaluate(() => {
  const r = document.querySelectorAll(
    '.el-table__body tr, .vxe-body--row',
  ).length;
  const empty = (
    document.querySelector('.el-table__empty-text, .el-empty__description')
      ?.innerText || ''
  )
    .trim()
    .slice(0, 60);
  return { rows: r, empty };
});
console.log('rows:', JSON.stringify(rows));
await browser.close();
