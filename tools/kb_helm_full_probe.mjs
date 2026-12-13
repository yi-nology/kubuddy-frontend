#!/usr/bin/env node
/** 探针11：现网原版 —— 单会话一次采齐：
 *  ① helm 其它子页是否存在导出/下载入口；
 *  ② 列设置抽屉逐行的「显示 / 排序」开关可用性；
 *  ③ 筛选区（集群/命名空间）所在的容器链 + 展开钮的完整样式。
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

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

const out = { pages: {} };

// ① 列设置抽屉逐行开关
await page.goto(BASE + '/helm/releases/list?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4000);
out.filterArea = await page.evaluate(() => {
  const labels = Array.from(
    document.querySelectorAll('.el-form-item__label, label'),
  )
    .map((l) => ({
      t: (l.innerText || '').trim(),
      chain: (function () {
        const c = [];
        let n = l;
        for (let i = 0; i < 5 && n; i++) {
          c.push(typeof n.className === 'string' ? n.className : n.tagName);
          n = n.parentElement;
        }
        return c;
      })(),
    }))
    .filter((x) => x.t);
  return labels;
});
await page
  .locator('.header-button-ri > button')
  .nth(1)
  .click({ timeout: 15000 });
await page.waitForTimeout(2000);
out.drawerRows = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  if (!d) return null;
  return Array.from(d.querySelectorAll('.el-table__body tbody tr')).map(
    (tr) => {
      const tds = Array.from(tr.querySelectorAll('td'));
      const label = (tds[0]?.innerText || '').trim();
      const sw = tds.slice(1).map((td) => {
        const s = td.querySelector('.el-switch');
        if (!s) return null;
        return {
          on: s.classList.contains('is-checked'),
          disabled: s.classList.contains('is-disabled'),
        };
      });
      return { label, show: sw[0] || null, sort: sw[1] || null };
    },
  );
});
await page.keyboard.press('Escape');
await page.waitForTimeout(600);

// ② 其它 helm 子页扫导出（单会话顺序访问）
const PAGES = [
  '/helm/events',
  '/helm/rollback',
  '/helm/upgrade',
  '/helm/marketplace/chartDetail',
  '/helm/marketplace/repoManager',
  '/helm/marketplace/list',
];
for (const p of PAGES) {
  await page.goto(BASE + p + '?clusterId=' + CLUSTER, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  });
  await page.waitForTimeout(3200);
  const d = await page.evaluate(() => {
    const hits = [];
    document.querySelectorAll('*').forEach((el) => {
      const t = (el.innerText || '').trim();
      if (
        el.children.length === 0 &&
        /导出|下载|export|download|CSV/i.test(t)
      ) {
        hits.push({
          t: t.slice(0, 50),
          visible: !!(el.offsetWidth || el.offsetHeight),
          tag: el.tagName,
        });
      }
    });
    const btns = Array.from(document.querySelectorAll('button, .el-button'))
      .map((b) => (b.innerText || '').trim())
      .filter(Boolean);
    return { url: location.href, hits, btns };
  });
  out.pages[p] = d;
  console.log('==', p, 'url', d.url);
  console.log('   btns', JSON.stringify(d.btns));
  console.log('   exportHits', JSON.stringify(d.hits));
}
writeFileSync('/tmp/helm-full-orig.json', JSON.stringify(out, null, 1));
console.log('filterArea', JSON.stringify(out.filterArea, null, 1));
console.log('drawerRows', JSON.stringify(out.drawerRows, null, 1));
await browser.close();
