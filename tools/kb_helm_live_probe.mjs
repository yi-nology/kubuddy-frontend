#!/usr/bin/env node
/** 探针4：现网/本机任一侧的 helm 页 —— 全量按钮 + 导出痕迹 + 表头 + 表格列 + 行内动作。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082').replace(/\/$/, '');
const SIDE = arg('side', 'orig');
const USER = arg('user', 'admin');
const PASS = arg('pass', '');
const CLUSTER = arg('cluster-id', '');
const PATHS = arg('paths', '/helm/releases/list')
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
await page.waitForTimeout(1500);
console.log('login ->', page.url());

const out = { side: SIDE, base: BASE, pages: {} };
for (const p of PATHS) {
  const url =
    BASE +
    p +
    (CLUSTER ? (p.includes('?') ? '&' : '?') + 'clusterId=' + CLUSTER : '');
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(4000);
  const d = await page.evaluate(() => {
    const res = {
      url: location.href,
      buttons: [],
      exportHits: [],
      headerLeft: null,
      headerRight: null,
      cols: [],
      rowActions: [],
      menuItems: [],
    };
    document
      .querySelectorAll('button, .el-button, a.el-link, [role=button]')
      .forEach((el) => {
        const t = (el.innerText || el.textContent || '').trim();
        const svg = el.querySelector('svg path');
        const chain = [];
        let n = el;
        for (let i = 0; i < 4 && n; i++) {
          chain.push(typeof n.className === 'string' ? n.className : n.tagName);
          n = n.parentElement;
        }
        res.buttons.push({
          t,
          testid: el.getAttribute('data-testid') || '',
          svg: svg ? svg.getAttribute('d').slice(0, 40) : '',
          chain,
        });
      });
    document.querySelectorAll('*').forEach((el) => {
      const t = (el.innerText || '').trim();
      if (el.children.length === 0 && /导出|export|Export|下载|CSV/i.test(t)) {
        res.exportHits.push({
          t,
          tag: el.tagName,
          cls: typeof el.className === 'string' ? el.className : '',
          visible: !!(el.offsetWidth || el.offsetHeight),
          chain: (function () {
            const c = [];
            let n = el;
            for (let i = 0; i < 5 && n; i++) {
              c.push(typeof n.className === 'string' ? n.className : n.tagName);
              n = n.parentElement;
            }
            return c;
          })(),
        });
      }
    });
    const hl = document.querySelector('.header-button-lf');
    if (hl) res.headerLeft = hl.outerHTML.slice(0, 2500);
    const hr = document.querySelector('.header-button-ri');
    if (hr) res.headerRight = hr.outerHTML.slice(0, 3500);
    document
      .querySelectorAll('.el-table__header th, .vxe-header--column')
      .forEach((th) => res.cols.push((th.innerText || '').trim()));
    document
      .querySelectorAll(
        '.el-table__body-wrapper tbody tr td:last-child button, .vxe-body--row td:last-child button',
      )
      .forEach((b) => res.rowActions.push((b.innerText || '').trim()));
    document
      .querySelectorAll('.el-menu-item, .el-sub-menu__title')
      .forEach((m) => {
        const t = (m.innerText || '').trim();
        if (t) res.menuItems.push(t);
      });
    return res;
  });
  out.pages[p] = d;
  console.log('==', p, 'url', d.url);
  console.log(
    '  buttons:',
    JSON.stringify(
      d.buttons.map(
        (b) =>
          (b.t || (b.svg ? '[svg:' + b.svg.slice(0, 12) + ']' : '[icon]')) +
          (b.testid ? '#' + b.testid : ''),
      ),
    ),
  );
  console.log('  exportHits:', JSON.stringify(d.exportHits));
  console.log('  cols:', JSON.stringify(d.cols));
  console.log('  rowActions:', JSON.stringify(d.rowActions));
}
writeFileSync('/tmp/helm-live-' + SIDE + '.json', JSON.stringify(out, null, 1));
await browser.close();
