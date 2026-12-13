#!/usr/bin/env node
/** 回归验证：勾选树节点 ⇒ 请求范围正确（cid/ns），且能恢复。 */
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
const listReqs = [];
page.on('request', (r) => {
  if (/\/cluster-cache\?/.test(r.url())) {
    const u = new URL(r.url());
    if (u.searchParams.get('resource') === 'pods')
      listReqs.push(u.searchParams.get('clusterIdNamespaces') ?? '(none)');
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

listReqs.length = 0;
await page.goto(BASE + '/k8s/api/pods?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(6000);
console.log('first screen scope:', JSON.stringify(listReqs.slice(0, 2)));

// 点第一个命名空间节点的复选框
const clicked = await page.evaluate(() => {
  const nodes = Array.from(document.querySelectorAll('.el-tree-node'));
  const target = nodes.find((n) => /default/.test(n.innerText || ''));
  if (!target) return 'no default node';
  const cb = target.querySelector('.el-checkbox');
  if (!cb) return 'no checkbox';
  cb.click();
  return 'clicked ' + (target.innerText || '').trim().slice(0, 20);
});
console.log('click:', clicked);
await page.waitForTimeout(3500);
console.log('after click scope:', JSON.stringify(listReqs.slice(-3)));

// chip 状态
const chip = await page.evaluate(() => {
  const c = document.querySelector(
    '[data-testid="kb-scope-summary"], .kb-scope-chip',
  );
  return c ? (c.innerText || '').trim() : null;
});
console.log('scope chip:', chip);
await browser.close();
