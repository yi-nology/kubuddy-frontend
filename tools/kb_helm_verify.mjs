#!/usr/bin/env node
/** helm 列表页双侧逐项验证：三圆钮 / 列设置抽屉 / 窄屏「展开」/ 搜索钮 / 刷新钮。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const WIDTH = Number(arg('width', '1440'));
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const out = { side: SIDE, width: WIDTH };
const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: WIDTH, height: 900 },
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

await page.goto(BASE + '/helm/releases/list?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4000);

// ① 筛选区 + 「展开」按钮
out.filters = await page.evaluate(() => {
  const op =
    document.querySelector('.operation') ||
    document.querySelector('.search-card, form');
  const labels = Array.from(
    (op || document).querySelectorAll('.el-form-item__label, label'),
  )
    .map((l) => (l.innerText || '').trim())
    .filter(Boolean);
  const btns = Array.from(
    (op || document).querySelectorAll('button, .el-button'),
  )
    .map((b) => (b.innerText || '').trim())
    .filter(Boolean);
  return {
    labels,
    btns,
    visible: op ? !!(op.offsetWidth || op.offsetHeight) : false,
  };
});

// ② 表头右侧圆钮
out.circles = await page.evaluate(() => {
  const hdr = document.querySelector('.header-button-ri');
  if (!hdr) return null;
  return Array.from(hdr.querySelectorAll('button')).map((b) => {
    const p = b.querySelector('svg path');
    return {
      d: p ? p.getAttribute('d').slice(0, 24) : '',
      circle: b.classList.contains('is-circle'),
    };
  });
});

// ③ 表格列
out.cols = await page.evaluate(() =>
  Array.from(
    document.querySelectorAll('.el-table__header th, .vxe-header--column'),
  )
    .map((th) => (th.innerText || '').trim())
    .filter(Boolean),
);

// ④ 列设置抽屉
const colBtn = page.locator('.header-button-ri > button').nth(1);
await colBtn.click({ timeout: 15000 }).catch(() => {});
await page.waitForTimeout(1800);
out.drawer = await page.evaluate(() => {
  const d = document.querySelector('.el-drawer');
  if (!d) return null;
  const r = d.getBoundingClientRect();
  const rows = Array.from(d.querySelectorAll('.el-table__body tbody tr')).map(
    (tr) => {
      const tds = Array.from(tr.querySelectorAll('td'));
      const sw = tds.slice(1).map((td) => {
        const s = td.querySelector('.el-switch');
        return s
          ? {
              on: s.classList.contains('is-checked'),
              disabled: s.classList.contains('is-disabled'),
            }
          : null;
      });
      return {
        label: (tds[0]?.innerText || '').trim(),
        show: sw[0] || null,
        sort: sw[1] || null,
      };
    },
  );
  const heads = Array.from(d.querySelectorAll('.el-table__header th')).map(
    (th) => (th.innerText || '').trim(),
  );
  const btns = Array.from(d.querySelectorAll('button')).map((b) => ({
    t: (b.innerText || '').trim(),
    cls: b.className.slice(0, 40),
  }));
  return {
    width: Math.round(r.width),
    dir: getComputedStyle(d).direction,
    title: d.getAttribute('aria-label') || '',
    heads,
    rows,
    btns,
    text: (d.innerText || '').trim().replace(/\n+/g, '|'),
  };
});

// ⑤ 关掉「名称」显示 ⇒ 表格列变化
if (out.drawer) {
  await page.evaluate(() => {
    const d = document.querySelector('.el-drawer');
    const tr = Array.from(d.querySelectorAll('.el-table__body tbody tr')).find(
      (t) => (t.querySelector('td')?.innerText || '').trim() === '名称',
    );
    if (tr) tr.querySelectorAll('.el-switch')[0].click();
  });
  await page.waitForTimeout(1200);
  out.colsAfterHideName = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll('.el-table__header th, .vxe-header--column'),
    )
      .map((th) => (th.innerText || '').trim())
      .filter(Boolean),
  );
  // 恢复
  await page.evaluate(() => {
    const d = document.querySelector('.el-drawer');
    const tr = Array.from(d.querySelectorAll('.el-table__body tbody tr')).find(
      (t) => (t.querySelector('td')?.innerText || '').trim() === '名称',
    );
    if (tr) tr.querySelectorAll('.el-switch')[0].click();
  });
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
}

// ⑥ 搜索钮 ⇒ 筛选区显隐
const searchBtn = page.locator('[data-testid="kb-table-search-toggle"]');
await searchBtn.click({ timeout: 15000 }).catch(() => {});
await page.waitForTimeout(1200);
out.afterSearchToggle = await page.evaluate(() => {
  const op =
    document.querySelector('.operation') ||
    document.querySelector('.search-card, form');
  return { visible: op ? !!(op.offsetWidth || op.offsetHeight) : null };
});
// 恢复
await searchBtn.click({ timeout: 8000 }).catch(() => {});
await page.waitForTimeout(800);

// ⑦ 刷新钮 ⇒ 请求
const reqs = [];
page.on('request', (r) => {
  if (/\/api\/helm/.test(r.url()))
    reqs.push(r.method() + ' ' + new URL(r.url()).pathname);
});
const refreshBtn = page.locator('.header-button-ri > button').nth(0);
await refreshBtn.click({ timeout: 15000 }).catch(() => {});
await page.waitForTimeout(2500);
out.refreshRequests = reqs;

writeFileSync(
  '/tmp/helm-verify-' + SIDE + '-' + WIDTH + '.json',
  JSON.stringify(out, null, 1),
);
console.log(JSON.stringify(out, null, 1));
await browser.close();
