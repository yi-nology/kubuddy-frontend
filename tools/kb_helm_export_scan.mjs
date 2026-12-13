#!/usr/bin/env node
/** 探针7：原版 —— ① 找有 Release 的命名空间；② 全量 helm 子页扫导出/下载入口。 */
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const PATHS = arg('paths', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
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
await page.waitForTimeout(2000);

// ① 找有 Release 的命名空间
const nsHits = await page.evaluate(async (clusterId) => {
  const r = await fetch('/k8s-api/' + clusterId + '/api/v1/namespaces');
  const j = await r.json();
  const items = j?.items ?? [];
  const hits = [];
  for (const it of items) {
    const ns = it?.metadata?.name;
    if (!ns) continue;
    try {
      const rr = await fetch(
        '/api/helm.kuboard.cn/v4/' +
          clusterId +
          '/namespaces/' +
          ns +
          '/releases',
      );
      const jj = await rr.json();
      const d = jj?.data;
      const n = Array.isArray(d) ? d.length : d?.items ? d.items.length : -1;
      if (n > 0) hits.push({ ns, n });
    } catch {}
  }
  return { total: items.length, hits };
}, CLUSTER);
console.log('ns with releases:', JSON.stringify(nsHits));

// ② 全量 helm 子页扫导出
for (const p of PATHS) {
  await page.goto(
    BASE + p + (p.includes('?') ? '&' : '?') + 'clusterId=' + CLUSTER,
    { waitUntil: 'domcontentloaded', timeout: 120000 },
  );
  await page.waitForTimeout(3500);
  const d = await page.evaluate(() => {
    const hits = [];
    document.querySelectorAll('*').forEach((el) => {
      const t = (el.innerText || '').trim();
      if (
        el.children.length === 0 &&
        /导出|下载|export|download|CSV|csv/i.test(t)
      ) {
        hits.push({
          t: t.slice(0, 60),
          visible: !!(el.offsetWidth || el.offsetHeight),
          tag: el.tagName,
        });
      }
    });
    const hdr = document.querySelector('.header-button-ri');
    return {
      hits,
      headerRightCount: hdr ? hdr.querySelectorAll('button').length : 0,
      buttons: Array.from(document.querySelectorAll('button, .el-button'))
        .map((b) => (b.innerText || '').trim())
        .filter(Boolean),
    };
  });
  console.log(
    '==',
    p,
    'headerRightButtons',
    d.headerRightCount,
    'textBtns',
    JSON.stringify(d.buttons),
  );
  console.log('   exportHits', JSON.stringify(d.hits));
}
await browser.close();
