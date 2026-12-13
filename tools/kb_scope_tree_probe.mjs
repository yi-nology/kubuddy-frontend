#!/usr/bin/env node
/** 拦截原版 cluster-namespace-tree 响应 —— 看树数据形态（单集群 vs 多集群）。 */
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

let treeResp = null;
page.on('response', async (r) => {
  if (/cluster-namespace-tree|namespace-tree/.test(r.url())) {
    try {
      treeResp = {
        url: r.url().slice(0, 200),
        body: (await r.text()).slice(0, 3000),
      };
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
await page.waitForTimeout(2000);

console.log('treeResp url:', treeResp ? treeResp.url : 'NONE');
if (treeResp) {
  try {
    const j = JSON.parse(treeResp.body);
    const d = j?.data ?? j;
    const brief = (n, depth) => {
      if (!n || depth > 4) return null;
      const out = { keys: Object.keys(n).slice(0, 12) };
      for (const k of [
        'id',
        'key',
        'name',
        'label',
        'title',
        'clusterId',
        'namespace',
        'type',
        'kind',
        'level',
      ]) {
        if (n[k] !== undefined && n[k] !== null && typeof n[k] !== 'object')
          out[k] = n[k];
      }
      const kids = n.children ?? n.items ?? n.kids ?? n.nodes;
      if (Array.isArray(kids))
        out.children = kids.slice(0, 5).map((x) => brief(x, depth + 1));
      return out;
    };
    const items = Array.isArray(d) ? d : (d.treeItems ?? d.items ?? d);
    console.log(
      'data type:',
      Array.isArray(items) ? 'array' : typeof items,
      '| count:',
      Array.isArray(items) ? items.length : '-',
    );
    if (Array.isArray(items))
      console.log(
        'treeItems:',
        JSON.stringify(
          items.slice(0, 5).map((x) => brief(x, 0)),
          null,
          1,
        ).slice(0, 3500),
      );
    else
      console.log(
        'data:',
        JSON.stringify(brief(items, 0), null, 1).slice(0, 2000),
      );
  } catch (e) {
    console.log('parse fail, raw:', treeResp.body.slice(0, 800));
  }
}
// 树 DOM 现状
const tree = await page.evaluate(() => {
  const t = document.querySelector('.el-tree');
  if (!t) return null;
  return {
    text: (t.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 300),
    nodeCount: t.querySelectorAll('.el-tree-node').length,
    empty: !!t.querySelector('.el-tree__empty-block'),
  };
});
console.log('tree DOM:', JSON.stringify(tree));
await browser.close();
