#!/usr/bin/env node
/** 在原版页面上下文里直连 API：正确范围下 configmaps 有没有数据。 */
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
await page.waitForTimeout(2000);

const out = await page.evaluate(async (cid) => {
  const probe = async (label, url) => {
    try {
      const r = await fetch(url);
      const t = await r.text();
      let n = -1;
      try {
        const j = JSON.parse(t);
        const d = j?.data;
        n = Array.isArray(d)
          ? d.length
          : d?.list
            ? d.list.length
            : d?.items
              ? d.items.length
              : -1;
      } catch {}
      return { label, status: r.status, n, head: t.slice(0, 120) };
    } catch (e) {
      return { label, err: String(e).slice(0, 80) };
    }
  };
  const base = '/api/cluster.kuboard.cn/v4/cluster-cache';
  const res = [];
  // 1) 页面用的畸形范围
  res.push(
    await probe(
      'page-scope(a)',
      base +
        '?pageNum=1&pageSize=20&apiGroup=&resource=configmaps&namespaced=true&clusterIdNamespaces=a',
    ),
  );
  // 2) 正确范围 cluster/ns
  res.push(
    await probe(
      'correct ns=default',
      base +
        '?pageNum=1&pageSize=20&apiGroup=&resource=configmaps&namespaced=true&clusterIdNamespaces=' +
        encodeURIComponent(cid + '/default'),
    ),
  );
  // 3) 全命名空间（不带 clusterIdNamespaces）
  res.push(
    await probe(
      'no scope',
      base +
        '?pageNum=1&pageSize=20&apiGroup=&resource=configmaps&namespaced=true&clusterIdNamespaces=',
    ),
  );
  // 4) 对照：pods 正确范围
  res.push(
    await probe(
      'pods correct',
      base +
        '?pageNum=1&pageSize=20&apiGroup=&resource=pods&namespaced=true&clusterIdNamespaces=' +
        encodeURIComponent(cid + '/default'),
    ),
  );
  return res;
}, CLUSTER);
console.log(JSON.stringify(out, null, 1));
await browser.close();
