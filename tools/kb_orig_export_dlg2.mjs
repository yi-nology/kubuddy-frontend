#!/usr/bin/env node
/** 原版导出对话框：截图 + dump 弹层 HTML（列可能不是 .el-checkbox）。 */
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
await page.waitForTimeout(5000);
for (let i = 0; i < 20; i++) {
  const ready = await page.evaluate(
    () => document.querySelectorAll('.el-table__header th').length > 0,
  );
  if (ready) break;
  await page.waitForTimeout(1000);
}
await page.click('[data-testid="kb-list-export-csv"]');
await page.waitForTimeout(4000);

const info = await page.evaluate(() => {
  // 找「导出 CSV」文本所在的最小可见祖先
  let target = null;
  document.querySelectorAll('*').forEach((el) => {
    if (target) return;
    const t = (el.innerText || '').trim();
    if (
      t.startsWith('导出 CSV') &&
      el.children.length <= 12 &&
      (el.offsetWidth || el.offsetHeight)
    )
      target = el;
  });
  if (!target) return { none: true };
  const r = target.getBoundingClientRect();
  return {
    cls: (target.className || '').toString().slice(0, 80),
    rect: {
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
    },
    text: (target.innerText || '').trim().replace(/\n+/g, ' | ').slice(0, 800),
    html: target.outerHTML.slice(0, 3000),
  };
});
console.log(JSON.stringify(info, null, 1).slice(0, 4000));
// 全页截图 + 弹层清单
await page.screenshot({ path: '/tmp/orig-export-full.png', fullPage: false });
const layers = await page.evaluate(() => {
  const out = [];
  document
    .querySelectorAll(
      'body > *, .el-popper, .el-overlay, .el-dialog, .el-drawer, [class*=export]',
    )
    .forEach((e) => {
      const vis = !!(e.offsetWidth || e.offsetHeight);
      const t = (e.innerText || '').trim().replace(/\s+/g, ' | ');
      if (vis && t && t.length < 1200)
        out.push({
          cls: (e.className || '').toString().slice(0, 70),
          t: t.slice(0, 400),
        });
    });
  return out.slice(0, 12);
});
console.log('LAYERS', JSON.stringify(layers, null, 1).slice(0, 3000));
console.log('shot saved');

await browser.close();
