// 深度对拍探针 v2：抓此前没对拍过的维度 ——
//   · 行内操作按钮（第一行）　· 分页文案　· 空态文案
//   · 首行单元格文本（列集合代理：两侧表格结构不同，用行内单元格反推列）
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATHS = (arg('paths', '/k8s/api/pods') || '').split(',');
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
for (let r = 0; r < 5; r++) {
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
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    // 1) 行内操作按钮（第一行里 class 含 op-actions / 操作区 的容器）
    const opBox = [
      ...document.querySelectorAll(
        '[class*="op-actions"], [class*="op-action"]',
      ),
    ]
      .filter(vis)
      .map((el) =>
        [...el.querySelectorAll('button, a')]
          .filter(vis)
          .map(T)
          .filter(Boolean),
      );
    const rowActions = opBox.length ? opBox[0] : [];
    // 2) 分页文案
    const pg = [
      ...document.querySelectorAll('.el-pagination, [class*="pagination"]'),
    ]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    // 3) 空态文案
    const empty = [
      ...document.querySelectorAll('[class*="empty"], .el-table__empty-text'),
    ]
      .filter(vis)
      .map(T)
      .filter(Boolean)
      .slice(0, 2);
    // 4) 首行单元格（列集合代理）：取含「操作」的最内层可见行容器
    let cols = [];
    const cells = [...document.querySelectorAll('*')].filter((el) => {
      if (!vis(el) || el.children.length !== 0) return false;
      const t = T(el);
      return t.length > 0 && t.length < 24;
    });
    const nameCell = cells.find(
      (el) => T(el).length > 0 && !/操作|更多|展开/.test(T(el)),
    );
    if (nameCell && nameCell.parentElement) {
      const row = nameCell.parentElement;
      cols = [...row.children]
        .filter(vis)
        .map((c) => T(c).slice(0, 18))
        .filter(Boolean);
    }
    return { rowActions, pager: pg, empty, cols };
  });

const out = { base: BASE, pages: {} };
for (const p of PATHS) {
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
  out.pages[p] = fp;
  console.error(
    '[stage] ' +
      p +
      ' cols=' +
      JSON.stringify(fp.cols) +
      ' actions=' +
      JSON.stringify(fp.rowActions),
  );
}
if (OUT) {
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.error('[stage] 已写入 ' + OUT);
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
