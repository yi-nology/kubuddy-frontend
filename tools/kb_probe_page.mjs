// 逐页 DOM 取证探针：对拍时定位「差异到底长什么样」的现场证据。
//
// 用法：node tools/kb_probe_page.mjs --base http://10.10.10.22:30896 \
//   --paths /k8s/api/nodes,/cluster/clusters --pass-env KB_PASS [--wait 30000] [--click '展开当前行']
//
// 输出：URL/标题、工具栏按钮、表头（排除 vxe 固定列副本）、首行单元格文本 + HTML 片段、
//       行数、克隆计数、分页文案、控制台错误。
import { chromium } from 'playwright';

function arg(n, d) {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
}
const BASE = (arg('base', 'http://127.0.0.1:8080') || '').replace(/\/$/, '');
const PATHS = (arg('paths', '') || arg('path', '/')).split(',').filter(Boolean);
const USER = arg('user', 'admin');
const PASS = process.env.KB_PASS || arg('pass', '');
const EXE = arg('exe', '');
const WAIT = Number(arg('wait', '20000'));
const CLICK = arg('click', '');

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
});
page.on('pageerror', (e) =>
  consoleErrors.push('PAGEERROR ' + String(e).slice(0, 300)),
);

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 90000 });
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill(USER, { timeout: 60000 });
await page
  .locator('input[type="password"]')
  .first()
  .fill(PASS, { timeout: 60000 });
await page
  .locator(
    'button[type="submit"], button:has-text("登录"), button:has-text("Login")',
  )
  .first()
  .click({ timeout: 20000 });
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(1500);

for (const p of PATHS) {
  consoleErrors.length = 0;
  await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(WAIT);
  if (CLICK) {
    await page
      .getByLabel(CLICK)
      .first()
      .click({ timeout: 8000 })
      .catch((e) => console.log('[click-fail]', String(e).slice(0, 120)));
    await page.waitForTimeout(2500);
  }
  const info = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const cloneSel =
      '.vxe-table--fixed-left-wrapper, .vxe-table--fixed-right-wrapper';
    const notClone = (el) => !el.closest(cloneSel);
    const allRows = [
      ...document.querySelectorAll('.vxe-body--row, .el-table__row'),
    ].filter(vis);
    const mainRows = allRows.filter(notClone);
    const mainTh = [...document.querySelectorAll('th')]
      .filter(vis)
      .filter(notClone);
    const toolbar = [
      ...document.querySelectorAll(
        'main button, main .el-button, main [role="button"]',
      ),
    ]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    const pager = [...document.querySelectorAll('.el-pagination, .vxe-pager')]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    const rowCells = (r) =>
      r
        ? [...r.querySelectorAll('td')].map((td) => ({
            t: T(td),
            html: td.innerHTML.slice(0, 260),
          }))
        : [];
    const labels = [...document.querySelectorAll('[class*="label"]')]
      .filter(vis)
      .map(T)
      .filter((t) => t && t.length <= 40);
    return {
      url: location.pathname + location.search,
      title: document.title,
      cloneWrappers: document.querySelectorAll(cloneSel).length,
      rowsAll: allRows.length,
      rowsMain: mainRows.length,
      thMain: mainTh.map(T),
      toolbar: [...new Set(toolbar)].slice(0, 24),
      pager: [...new Set(pager)],
      row0: rowCells(mainRows[0]),
      row1: rowCells(mainRows[1]),
      labels: [...new Set(labels)].slice(0, 30),
    };
  });
  info.consoleErrors = consoleErrors.slice(0, 5);
  console.log(JSON.stringify(info));
}
await browser.close();
