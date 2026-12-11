// 批量页面对拍探针：同一批页面采结构指纹，供两侧 diff。
// 用法: KB_PASS=xxx node tools/kb_sweep.mjs --base http://… --exe '<chrome>' \
//         --paths /a,/b --out /tmp/sweep.json [--settle 8000] [--ready 60000]
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATHS = (arg('paths', '/k8s/api/namespaces') || '').split(',');
const OUT = arg('out', '');
const READY = Number(arg('ready', '60000'));
const SETTLE = Number(arg('settle', '8000'));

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
  if (m.type() === 'error') consoleErrors.push((m.text() || '').slice(0, 160));
});

async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 150000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 150000 });
await page.waitForTimeout(3000);
for (let round = 1; round <= 5; round++) {
  await fillStable('input[type="text"], input:not([type])', 'admin');
  await fillStable('input[type="password"]', PASS);
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 30000 })
    .catch(() => {});
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 180000 })
    .catch(() => {});
  if (!/\/login/.test(page.url())) break;
  await page.waitForTimeout(3000);
}
await page.waitForTimeout(4000);

const fingerprint = () =>
  page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const labels = [...document.querySelectorAll('.el-form-item__label')]
      .filter(vis)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { t: T(el), x: r.x, y: r.y };
      })
      .filter((i) => i.t)
      .sort((a, b) => Math.round(a.y / 20) - Math.round(b.y / 20) || a.x - b.x)
      .map((i) => i.t);
    const toolbar = [
      ...document.querySelectorAll('button, a.el-button, .el-button'),
    ]
      .filter(vis)
      .filter((el) => !el.closest('.el-pagination, .vxe-pager'))
      .filter((el) => !el.closest('.el-table, .vxe-table'))
      .filter((el) => !el.closest('.el-dialog, .el-message-box, .el-popover'))
      .map(T)
      .filter(Boolean);
    const ths = [
      ...document.querySelectorAll('.vxe-header th, .el-table__header th'),
    ]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    const rows = document.querySelectorAll(
      '.vxe-body--row, .el-table__body tr',
    ).length;
    return {
      url: location.pathname,
      title: document.title,
      labels,
      toolbar,
      ths,
      rows,
    };
  });

const out = { base: BASE, pages: {} };
for (const p of PATHS) {
  consoleErrors.length = 0;
  await page
    .goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 90000 })
    .catch(() => {});
  const t0 = Date.now();
  while (Date.now() - t0 < READY) {
    const has = await page
      .evaluate(
        () =>
          !!document.querySelector(
            '.el-form-item__label, .vxe-header, .el-table__header',
          ),
      )
      .catch(() => false);
    if (has) break;
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(SETTLE);
  const fp = await fingerprint();
  fp.consoleErrors = consoleErrors.slice(0, 5);
  out.pages[p] = fp;
  console.error(
    '[stage] ' +
      p +
      ' labels=' +
      JSON.stringify(fp.labels) +
      ' rows=' +
      fp.rows +
      ' err=' +
      fp.consoleErrors.length,
  );
}
if (OUT) {
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.error('[stage] 已写入 ' + OUT);
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
