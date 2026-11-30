#!/usr/bin/env node
/**
 * 翻页活体验证：
 *  A. 客户端分页（/k8s/api/pods，134 行）：点第 2 页 ⇒ 首行变化、行数不变、总数不变；
 *  B. 服务端分页（/audit/event）：点第 2 页 ⇒ 必须发出带 pageNum=2 的请求且首行变化。
 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill('Kuboard123');
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(2000);

const readGrid = async () => {
  // ⚠️ 显式短超时（5s）：locator 默认 30s ⇒ 页面没表格时逐个等满 30s ⇒ 门禁被拖成半小时。
  const pagerText = await page
    .locator('.vxe-pager--total')
    .first()
    .innerText({ timeout: 5000 })
    .catch(() => '');
  const rows = await page.locator('.vxe-body--row').count();
  const firstRow = await page
    .locator('.vxe-body--row')
    .first()
    .innerText({ timeout: 5000 })
    .catch(() => '');
  const active = await page
    .locator('.vxe-pager--num-btn.is--active')
    .first()
    .innerText({ timeout: 5000 })
    .catch(() => '');
  const pageBtns = await page.locator('.vxe-pager--num-btn').allInnerTexts();
  return {
    active,
    firstRow,
    pageBtns,
    pagerText,
    rows,
    total: Number((pagerText.match(/(\d+)/) || [])[1] ?? -1),
  };
};

/**
 * 等待表格出数。
 * ⚠️ 2026-11-30：pods 页数据走 k8s 代理 ⇒ 隧道抖动时该页会空；
 *   此前固定等 3s 就读表 ⇒ 抖动一次就判「样本不足」⇒ **假红**
 *   （同一次门禁的另一步骤、同一页面实测 160 条/20 行正常；独立复测 444ms 出数）。
 *   ⇒ 改为「等出数（最多 timeoutMs）+ 最多 3 次重试」，仍无数据才判失败。
 */
const waitGridReady = async (timeoutMs = 20000) => {
  const t0 = Date.now();
  let g = await readGrid();
  while (g.rows === 0 && Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(400);
    g = await readGrid();
  }
  return g;
};

const clickPage2 = async () => {
  const btn = page.locator('.vxe-pager--num-btn', { hasText: /^2$/ }).first();
  if ((await btn.count()) === 0) return false;
  await btn.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(2500);
  return true;
};

const out = { fail: [] };

// ---------- A. 客户端分页 ----------
let a1 = null;
for (let attempt = 1; attempt <= 3; attempt++) {
  await page.goto(BASE + '/k8s/api/pods', { waitUntil: 'domcontentloaded' });
  a1 = await waitGridReady(20000);
  if (a1.rows > 0) break;
}
await clickPage2();
const a2 = await readGrid();
out.clientSide = { a1, a2 };
if (a1.total <= 20) {
  out.fail.push({
    where: 'A',
    why: '样本不足（total<=20）：3 次重试后仍无数据',
  });
} else {
  if (a2.active !== '2')
    out.fail.push({ where: 'A', why: `当前页码没变成 2（实际 ${a2.active}）` });
  if (a2.firstRow === a1.firstRow)
    out.fail.push({ where: 'A', why: '翻页后首行没变（客户端切片无效）' });
  if (a2.rows !== a1.rows)
    out.fail.push({
      where: 'A',
      why: `翻页后行数变了 ${a1.rows} -> ${a2.rows}`,
    });
  if (a2.total !== a1.total)
    out.fail.push({
      where: 'A',
      why: `翻页后总数变了 ${a1.total} -> ${a2.total}`,
    });
}

// ---------- B. 服务端分页 ----------
const reqs = [];
page.on('request', (r) => {
  if (r.url().includes('audit-event')) reqs.push(r.url());
});
await page.goto(BASE + '/audit/event', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
let b1 = await readGrid();
out.serverSide = { b1 };

if (!b1.pageBtns.includes('2')) {
  // ① 先把每页条数降到 10
  await page
    .locator('.vxe-pager--sizes .vxe-input--inner')
    .first()
    .click({ timeout: 5000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  await page
    .locator('.vxe-select--panel .vxe-option')
    .filter({ hasText: '10' })
    .first()
    .click({ timeout: 5000 })
    .catch(() => {});
  await page.waitForTimeout(2500);
  b1 = await readGrid();
  out.serverSide.afterSize = b1;
}
if (!b1.pageBtns.includes('2')) {
  // ② 还不够 ⇒ 把时间窗口拉宽到两天
  const inputs = page.locator('.el-date-editor--datetimerange input');
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const start = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate() - 1)} 00:00:00`;
  const end = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} 23:59:59`;
  await inputs
    .first()
    .fill(start)
    .catch(() => {});
  await inputs
    .first()
    .press('Enter')
    .catch(() => {});
  await page.waitForTimeout(500);
  await inputs
    .nth(1)
    .fill(end)
    .catch(() => {});
  await inputs
    .nth(1)
    .press('Enter')
    .catch(() => {});
  await page.waitForTimeout(3000);
  b1 = await readGrid();
  out.serverSide.afterRange = b1;
}

const b2pre = await readGrid();
reqs.length = 0;
const clicked = await clickPage2();
const b2 = await readGrid();
out.serverSide.b2 = b2;
out.serverSide.reqsAfterClick = [...reqs];
if (!clicked) {
  out.fail.push({ where: 'B', why: `没有第 2 页按钮（total=${b2pre.total}）` });
} else {
  if (b2.firstRow === b2pre.firstRow)
    out.fail.push({ where: 'B', why: '翻页后首行没变' });
  if (b2.active !== '2')
    out.fail.push({
      where: 'B',
      why: `分页器高亮没变成第 2 页（实际 ${b2.active}）`,
    });
  if (!reqs.some((u) => u.includes('pageNum=2'))) {
    out.fail.push({
      where: 'B',
      why: '翻页没有发出 pageNum=2 的请求（服务端分页未生效）',
    });
  }
  if (b2.total !== b2pre.total)
    out.fail.push({
      where: 'B',
      why: `翻页后总数变了 ${b2pre.total} -> ${b2.total}`,
    });
}

console.log(JSON.stringify(out, null, 2));
await browser.close();
process.exit(out.fail.length > 0 ? 1 : 0);
