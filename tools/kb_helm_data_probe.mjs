#!/usr/bin/env node
/** 探针3：原版 —— 找出有 Helm Release 的命名空间，再在该 ns 打开列表页完整 dump（含导出）。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082').replace(/\/$/, '');
const USER = arg('user', 'admin');
const PASS = arg('pass', '');
const CLUSTER = arg('cluster-id', '');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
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
await page.waitForTimeout(1500);

// 用页面里的登录态调业务 API，遍历命名空间找有 release 的
const found = await page.evaluate(async (clusterId) => {
  const nsRes = await fetch('/k8s-api/' + clusterId + '/api/v1/namespaces');
  const nsJson = await nsRes.json();
  const items = nsJson?.items ?? [];
  const out = [];
  for (const it of items) {
    const ns = it?.metadata?.name;
    if (!ns) continue;
    try {
      const r = await fetch(
        '/api/helm.kuboard.cn/v4/' +
          clusterId +
          '/namespaces/' +
          ns +
          '/releases',
      );
      const j = await r.json();
      const data = j?.data;
      const n = Array.isArray(data)
        ? data.length
        : data?.items
          ? data.items.length
          : -1;
      if (n > 0) out.push({ ns, n });
    } catch (e) {
      /* ignore */
    }
  }
  return { total: items.length, hits: out };
}, CLUSTER);
console.log('namespaces with releases:', JSON.stringify(found));

if (!found.hits.length) {
  console.log('NO RELEASES ANYWHERE');
  await browser.close();
  process.exit(0);
}

const ns = found.hits[0].ns;
await page.goto(
  BASE + '/helm/releases/list?clusterId=' + CLUSTER + '&namespace=' + ns,
  { waitUntil: 'domcontentloaded', timeout: 120000 },
);
await page.waitForTimeout(4000);

const dump = await page.evaluate(() => {
  const out = {
    url: location.href,
    buttons: [],
    exportTexts: [],
    headerLeft: null,
    headerRight: null,
    rowActions: [],
  };
  document.querySelectorAll('button, .el-button, a.el-link').forEach((el) => {
    const t = (el.innerText || el.textContent || '').trim();
    if (!t) return;
    const chain = [];
    let n = el;
    for (let i = 0; i < 4 && n; i++) {
      chain.push(typeof n.className === 'string' ? n.className : n.tagName);
      n = n.parentElement;
    }
    out.buttons.push({ t, chain });
  });
  document.querySelectorAll('*').forEach((el) => {
    const t = (el.innerText || '').trim();
    if (el.children.length === 0 && /导出|export|Export|下载|CSV|csv/.test(t)) {
      out.exportTexts.push({
        t,
        tag: el.tagName,
        cls: typeof el.className === 'string' ? el.className : '',
        visible: !!(el.offsetWidth || el.offsetHeight),
      });
    }
  });
  const hl = document.querySelector('.header-button-lf');
  if (hl) out.headerLeft = hl.outerHTML.slice(0, 2000);
  const hr = document.querySelector('.header-button-ri');
  if (hr) out.headerRight = hr.outerHTML.slice(0, 3000);
  return out;
});
dump.namespace = ns;
writeFileSync('/tmp/helm-orig-data.json', JSON.stringify(dump, null, 1));
console.log('url', dump.url);
console.log('buttons', JSON.stringify(dump.buttons.map((b) => b.t)));
console.log('exportTexts', JSON.stringify(dump.exportTexts));
console.log('headerLeft', dump.headerLeft);
await browser.close();
