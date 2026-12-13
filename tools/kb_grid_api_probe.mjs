#!/usr/bin/env node
/** 复刻侧：探 gridApi 暴露的数据取值方法。 */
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
  // vben 的 gridApi 常挂在 DOM 节点的 __vueParentComponent 上
  const el = document.querySelector('.vxe-grid');
  const chain = [];
  let n = el;
  while (n && chain.length < 12) {
    const cands = Object.keys(n).filter(
      (k) => k.startsWith('__vue') || k.startsWith('_'),
    );
    for (const k of cands) {
      const v = n[k];
      if (v && typeof v === 'object') {
        const keys = Object.keys(v);
        if (
          keys.includes('proxy') ||
          keys.includes('expose') ||
          keys.includes('ctx')
        )
          chain.push({ via: k, keys: keys.slice(0, 12) });
      }
    }
    n = n.parentElement;
  }
  return { chain: chain.slice(0, 6) };
});
console.log(JSON.stringify(d, null, 1).slice(0, 2500));
await browser.close();
