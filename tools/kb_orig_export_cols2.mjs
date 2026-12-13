#!/usr/bin/env node
/** 原版：configmaps 页用 scopes 参数（cid/*）打开，看导出按钮是否可用 + 对话框列。 */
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

const url = BASE + P + '?clusterId=' + CLUSTER + (QUERY ? '&' + QUERY : '');
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForTimeout(5000);
for (let i = 0; i < 20; i++) {
  const ready = await page.evaluate(
    () =>
      document.querySelectorAll('.el-table__header th, .vxe-header--column')
        .length > 0,
  );
  if (ready) break;
  await page.waitForTimeout(1000);
}
const st = await page.evaluate(() => {
  const b = document.querySelector('[data-testid="kb-list-export-csv"]');
  const heads = Array.from(document.querySelectorAll('.el-table__header th'))
    .map((th) => (th.innerText || '').trim())
    .filter(Boolean);
  return {
    url: location.href,
    exportDisabled: b
      ? b.disabled || b.classList.contains('is-disabled')
      : null,
    heads,
    rows: document.querySelectorAll('.el-table__body tr').length,
  };
});
console.log('STATE', JSON.stringify(st, null, 1));

if (st.exportDisabled === false) {
  await page.click('[data-testid="kb-list-export-csv"]');
  // 原版对话框的列是异步推导（Ja 走 tableData）⇒ 等列渲染出来
  for (let i = 0; i < 20; i++) {
    const n = await page.evaluate(
      () => document.querySelectorAll('.el-checkbox').length,
    );
    if (n > 0) break;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(1500);
  const dlg = await page.evaluate(() => {
    // 原版对话框容器名未知 ⇒ 全局找：含「导出 CSV ·」标题且可见的最小容器
    const cands = Array.from(document.querySelectorAll('body *')).filter(
      (e) => {
        if (e.children.length > 6) return false;
        const t = (e.innerText || '').trim();
        return (
          t.startsWith('导出 CSV') &&
          t.length < 900 &&
          (e.offsetWidth || e.offsetHeight)
        );
      },
    );
    const d = cands.sort(
      (a, b) => (a.innerText || '').length - (b.innerText || '').length,
    )[0];
    if (!d) {
      const pops = Array.from(
        document.querySelectorAll(
          '.el-overlay, .el-popper, [class*=dialog], [class*=modal]',
        ),
      )
        .filter((e) => e.offsetWidth || e.offsetHeight)
        .map((e) => ({
          cls: (e.className || '').toString().slice(0, 50),
          t: (e.innerText || '').trim().replace(/\n+/g, '|').slice(0, 300),
        }));
      return { none: true, pops: pops.slice(0, 5) };
    }
    const title = (d.innerText || '').trim().split('\n')[0];
    const cols = Array.from(d.querySelectorAll('.el-checkbox'))
      .map((c) => (c.innerText || '').trim())
      .filter(Boolean);
    const radios = Array.from(d.querySelectorAll('.el-radio'))
      .map((c) => (c.innerText || '').trim())
      .filter(Boolean);
    return {
      title,
      cols,
      radios,
      text: (d.innerText || '').trim().replace(/\n+/g, ' | ').slice(0, 700),
    };
  });
  console.log('DIALOG', JSON.stringify(dlg, null, 1));
}
await browser.close();
