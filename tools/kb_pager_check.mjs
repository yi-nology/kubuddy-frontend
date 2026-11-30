#!/usr/bin/env node
/**
 * 分页器活体验证：
 *  1. 分页器总数文案必须与实际行数口径一致（不再恒为「共 0 条记录」）；
 *  2. 有数据的页面，渲染行数必须 = min(total, pageSize)；
 *  3. 翻页必须真的换数据（点下一页后首行内容变化）。
 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';

// 有数据的表格页（期望 total > 0）
const DATA_PAGES = [
  '/auth/users',
  '/auth/groups',
  '/auth/roles',
  '/audit/event',
  '/k8s/api/nodes',
  '/k8s/api/pods',
  '/cluster/clusters',
  '/config/systemconfigs',
  '/agent-change-plans',
  '/helm/marketplace/list',
  '/helm/releases/list',
  '/helm/marketplace/repos',
  '/k8s/api/namespaces',
  '/k8s/api/services',
  '/k8s/api/configmaps',
  '/k8s/apps/deployments',
  '/k8s/api/events',
];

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

const out = { pages: {}, fail: [] };

const readGrid = async () => {
  // ⚠️ 显式短超时（5s）：locator 默认超时 30s ⇒ 页面没渲染出表格时，
  //    每个 locator 各等满 30s（4 个 locator ≈ 2 分钟/页 × 17 页 ≈ 半小时）
  //    ⇒ 门禁被无谓拖慢（实测卡在步骤 10 近 10 分钟无输出）。
  //    这里只取「有没有/多少」的信息，5s 足够；取不到就按空处理。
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
  const total = Number((pagerText.match(/(\d+)/) || [])[1] ?? -1);
  // 表体可见高度与「实际看得见」的行数（DOM 有行 ≠ 屏幕上看得见）
  const box = await page
    .evaluate(() => {
      const body = document.querySelector('.vxe-table--body-wrapper');
      const rows = [...document.querySelectorAll('.vxe-body--row')];
      if (!body) return { bodyH: -1, visible: -1 };
      const bh = body.getBoundingClientRect();
      const visible = rows.filter((r) => {
        const b = r.getBoundingClientRect();
        return b.bottom > bh.top + 1 && b.top < bh.bottom - 1;
      }).length;
      return { bodyH: Math.round(bh.height), visible };
    })
    .catch(() => ({ bodyH: -1, visible: -1 }));
  const sizeText = await page
    .locator('.vxe-pager--sizes .vxe-select__selected-item, .vxe-pager--sizes')
    .first()
    .innerText({ timeout: 5000 })
    .catch(() => '');
  const pageSize = Number((sizeText.match(/(\d+)/) || [])[1] ?? 0);
  return { ...box, firstRow, pageSize, pagerText, rows, total };
};

for (const route of DATA_PAGES) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const g = await readGrid();
  const expectRows = g.total > 0 ? Math.min(g.total, g.pageSize || 20) : 0;
  const rec = { ...g, expectRows };
  out.pages[route] = rec;
  if (g.total < 0) {
    out.fail.push({ route, why: '没有分页器总数文案' });
  } else if (g.total > 0 && g.rows === 0) {
    out.fail.push({ route, why: `total=${g.total} 但渲染 0 行` });
  } else if (g.pageSize > 0 && g.rows > g.pageSize) {
    out.fail.push({ route, why: `渲染 ${g.rows} 行 > pageSize ${g.pageSize}` });
  } else if (g.total > 0 && g.rows !== expectRows) {
    out.fail.push({
      route,
      why: `行数 ${g.rows} != 期望 ${expectRows}（total=${g.total}）`,
    });
  } else if (
    g.total > 0 &&
    g.firstRow.replace(/[\s\u3000]/g, '').length === 0
  ) {
    // 行在但单元格全空 ⇒ 又一个假绿（字段映射错位）
    out.fail.push({ route, why: '有行但首行没有任何可见文本（字段映射错位）' });
  } else if (g.total > 0 && g.visible > 0 && g.visible < Math.min(g.rows, 10)) {
    // DOM 有行但表体被压扁 ⇒ 屏幕上只看得到 2 行（height:auto 塌缩）
    out.fail.push({
      route,
      why: `表体只露 ${g.visible} 行（DOM ${g.rows} 行，bodyH=${g.bodyH}）`,
    });
  }
}

// 翻页语义（客户端切片 / 服务端分页）由 kb_pager_paging.mjs 单独断言：
// 本页在不同表格的分页语义不同（客户端切片 vs 服务端分页），
// 混在一个判据里会互相误判 ⇒ 拆开。
console.log(JSON.stringify(out, null, 2));
await browser.close();
process.exit(out.fail.length > 0 ? 1 : 0);
