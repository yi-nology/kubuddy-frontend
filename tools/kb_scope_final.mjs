#!/usr/bin/env node
/** 验证复刻树最终态：等命名空间加载完成后的节点数。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const nsReqs = [];
page.on('response', async (r) => {
  if (/api\/v1\/namespaces/.test(r.url())) {
    let n = -1;
    try {
      const j = JSON.parse(await r.text());
      n = (j?.items ?? []).length;
    } catch {}
    nsReqs.push({ url: r.url().slice(-70), n, status: r.status() });
  }
});
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2500);
await page.goto(BASE + '/k8s/api/pods?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
// 轮询树节点数直到稳定（最多 25s）
let last = 0,
  stable = 0;
for (let i = 0; i < 13; i++) {
  await page.waitForTimeout(2000);
  const n = await page.evaluate(
    () => document.querySelectorAll('.el-tree-node').length,
  );
  if (n === last && n > 0) {
    stable++;
    if (stable >= 3) break;
  } else {
    stable = 0;
  }
  last = n;
}
const final = await page.evaluate(() => {
  const t = document.querySelector('.el-tree');
  return {
    nodes: document.querySelectorAll('.el-tree-node').length,
    text: (t?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 300),
  };
});
console.log('ns requests:', JSON.stringify(nsReqs.slice(0, 4)));
console.log('final tree:', JSON.stringify(final));
await browser.close();
