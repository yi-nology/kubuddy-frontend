// 深度验证：复刻侧（30893）全页面走查 + r11 四处对齐点断言 + 原版（30895）同点对拍。
//
// 用法：node tools/kb_deep_verify.mjs [--base http://10.60.226.43:30893] [--orig http://10.60.226.43:30895]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

function arg(n, d) {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
}
function readEnv(file, key) {
  try {
    const txt = readFileSync(file, 'utf8');
    const m = txt.match(new RegExp('^' + key + '=(.*)$', 'm'));
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

const BASE = (arg('base', 'http://10.60.226.43:30893') || '').replace(
  /\/$/,
  '',
);
const ORIG = (arg('orig', 'http://10.60.226.43:30895') || '').replace(
  /\/$/,
  '',
);
const HOME = process.env.HOME || '';

const PAGES = [
  '/home/index',
  '/cluster/clusters',
  '/k8s/api/nodes',
  '/k8s/api/pods',
  '/k8s/api/events',
  '/k8s/resource-map',
  '/auth/users',
  '/auth/roles',
  '/helm/releases/list',
  '/audit/event',
];

async function login(page, base, user, pass) {
  await page.goto(base + '/login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(1500);
  await page
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill(user);
  await page.locator('input[type="password"]').first().fill(pass);
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click();
  await page.waitForTimeout(4000);
  return page.url();
}

/** 按表头文字定位列，返回首行单元格的内层结构特征 */
async function columnProbe(page, headerText) {
  return page.evaluate((text) => {
    const ths = [...document.querySelectorAll('table thead th')];
    const th = ths.find((e) => (e.innerText || '').includes(text));
    if (!th) return { found: false };
    const idx = ths.indexOf(th);
    const table = th.closest('table');
    // element-plus 把表头与表体拆成两个 <table>（header-wrapper / body-wrapper），
    // th.closest('table') 里没有 tbody ⇒ 行要从 .el-table 根上找。
    const root = th.closest('.el-table') || table;
    // element-plus 会给 th/td 打同一套列标识（el-table_N_column_M）⇒ 按标识配对，
    // 比按序号更稳（多级表头、fixed 列都会打乱序号）。
    const colKey =
      [...th.classList].find((c) => /_column_\d+$/.test(c)) || null;
    const rows = [...(root ? root.querySelectorAll('tbody tr') : [])];
    const row = rows.find(
      (r) => r.querySelector('td') && (r.innerText || '').trim().length > 0,
    );
    if (!row)
      return { found: true, empty: true, idx, colKey, rows: rows.length };
    let cell = colKey ? row.querySelector('td.' + colKey) : null;
    if (!cell) cell = row.children[idx] || null;
    if (!cell)
      return { found: true, empty: true, idx, colKey, rows: rows.length };
    return {
      found: true,
      empty: false,
      idx,
      colKey,
      text: (cell.innerText || '').trim().slice(0, 80),
      hasTag: !!cell.querySelector('.el-tag'),
      hasLink: !!cell.querySelector('a.el-link, .el-link'),
      linkText: (
        cell.querySelector('a.el-link, .el-link')?.innerText || ''
      ).trim(),
      html: cell.innerHTML.replace(/\s+/g, ' ').slice(0, 160),
    };
  }, headerText);
}

/** vxe-table 版列探测：表头表与表体表是两张独立 <table>，按列序号取首行单元格 */
async function vxeColumnProbe(page, headerText) {
  return page.evaluate((text) => {
    const headerTables = [
      ...document.querySelectorAll('table.vxe-table--header'),
    ];
    let idx = -1;
    for (const t of headerTables) {
      const heads = [...t.querySelectorAll('thead th')].map((h) =>
        (h.innerText || '').trim(),
      );
      const i = heads.findIndex((h) => h.includes(text));
      if (i >= 0) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return { found: false };
    const bodies = [...document.querySelectorAll('table.vxe-table--body')];
    for (const b of bodies) {
      const row = [...b.querySelectorAll('tbody tr')].find(
        (r) => (r.innerText || '').trim().length > 0,
      );
      const cell = row && row.children[idx];
      if (!cell) continue;
      const link = cell.querySelector('a.el-link, .el-link');
      const tag = cell.querySelector('.el-tag');
      return {
        found: true,
        empty: false,
        idx,
        text: (cell.innerText || '').trim().slice(0, 80),
        hasTag: !!tag,
        hasLink: !!link,
        tagText: (tag?.innerText || '').trim(),
        linkText: (link?.innerText || '').trim(),
        html: cell.innerHTML.replace(/\s+/g, ' ').slice(0, 200),
      };
    }
    return { found: true, empty: true, idx };
  }, headerText);
}

async function walk(page, base, pages) {
  const out = [];
  for (const path of pages) {
    const consoleErrors = [];
    const pageErrors = [];
    const failed = [];
    const onConsole = (m) => {
      if (m.type() === 'error')
        consoleErrors.push(String(m.text()).slice(0, 160));
    };
    const onPageErr = (e) => pageErrors.push(String(e).slice(0, 160));
    const onResp = (r) => {
      if (r.status() >= 400)
        failed.push(r.status() + ' ' + r.url().replace(base, '').slice(0, 110));
    };
    page.on('console', onConsole);
    page.on('pageerror', onPageErr);
    page.on('response', onResp);

    const t0 = Date.now();
    await page
      .goto(base + path, { waitUntil: 'domcontentloaded', timeout: 60000 })
      .catch(() => {});
    await page.waitForTimeout(5500);
    const loadMs = Date.now() - t0;

    const dom = await page.evaluate(() => {
      const header = document.querySelector('.vben-layout-header, header');
      const pagers = document.querySelectorAll('.el-pagination').length;
      const rows = document.querySelectorAll('table tbody tr').length;
      const brand = (
        document.querySelector('.vben-logo-title, .logo-title, [class*=logo]')
          ?.innerText || ''
      ).trim();
      return {
        pagers,
        rows,
        headerHeight: header
          ? Math.round(header.getBoundingClientRect().height)
          : null,
        brand: brand.slice(0, 40),
        title: document.title,
      };
    });

    out.push({
      path,
      loadMs,
      ...dom,
      consoleErrors: [...new Set(consoleErrors)].slice(0, 6),
      pageErrors: [...new Set(pageErrors)].slice(0, 4),
      failed: [...new Set(failed)].slice(0, 6),
    });

    page.off('console', onConsole);
    page.off('pageerror', onPageErr);
    page.off('response', onResp);
  }
  return out;
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

const report = { base: BASE, orig: ORIG, mine: {}, orig: {} };

// ── 复刻侧 ────────────────────────────────────────────────────────
report.mine.loginUrl = await login(
  page,
  BASE,
  readEnv(HOME + '/.kb-local/kubuddy-admin.env', 'KUBUDDY_ADMIN_USER') ||
    'admin',
  readEnv(HOME + '/.kb-local/kubuddy-admin.env', 'KUBUDDY_ADMIN_PASSWORD') ||
    '',
);
report.mine.pages = await walk(page, BASE, PAGES);

// helm：工具条 + 分页器
await page
  .goto(BASE + '/helm/releases/list', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  })
  .catch(() => {});
await page.waitForTimeout(5000);
report.mine.helm = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')]
    .map((b) => (b.innerText || '').trim())
    .filter(Boolean);
  return {
    buttons: [...new Set(btns)],
    pagers: document.querySelectorAll('.el-pagination').length,
    hasRepoManage: btns.some((t) => t.includes('仓库管理')),
  };
});

// audit：请求编号列
await page
  .goto(BASE + '/audit/event', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  })
  .catch(() => {});
await page.waitForTimeout(5000);
report.mine.auditRequestId = await columnProbe(page, '请求编号');

// events：关联对象列
await page
  .goto(BASE + '/k8s/api/events', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  })
  .catch(() => {});
await page.waitForTimeout(5000);
report.mine.eventsInvolved = await columnProbe(page, '关联对象');
report.mine.eventsInvolvedVxe = await vxeColumnProbe(page, '关联对象');

// ── 原版侧（同点对拍）──────────────────────────────────────────────
try {
  const origUser =
    readEnv(
      HOME + '/.kb-local/kubuddy-admin-kb-orig.env',
      'KUBUDDY_ADMIN_USER',
    ) || 'admin';
  const origPass =
    readEnv(
      HOME + '/.kb-local/kubuddy-admin-kb-orig.env',
      'KUBUDDY_ADMIN_PASSWORD',
    ) || '';
  report.orig.loginUrl = await login(page, ORIG, origUser, origPass);

  await page
    .goto(ORIG + '/helm/releases/list', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    })
    .catch(() => {});
  await page.waitForTimeout(6000);
  report.orig.helm = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button')]
      .map((b) => (b.innerText || '').trim())
      .filter(Boolean);
    return {
      buttons: [...new Set(btns)],
      pagers: document.querySelectorAll('.el-pagination').length,
      hasRepoManage: btns.some((t) => t.includes('仓库管理')),
    };
  });

  await page
    .goto(ORIG + '/audit/event', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    })
    .catch(() => {});
  await page.waitForTimeout(6000);
  report.orig.auditRequestId = await columnProbe(page, '请求编号');

  await page
    .goto(ORIG + '/k8s/api/events', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    })
    .catch(() => {});
  await page.waitForTimeout(6000);
  report.orig.eventsInvolved = await columnProbe(page, '关联对象');
  report.orig.eventsInvolvedVxe = await vxeColumnProbe(page, '关联对象');
} catch (e) {
  report.orig.error = String(e).slice(0, 200);
}

console.log(JSON.stringify(report, null, 1));
await browser.close();
