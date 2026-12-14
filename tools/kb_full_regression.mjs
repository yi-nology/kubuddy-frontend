#!/usr/bin/env node
/**
 * KuBuddy —— 43 环境「完整页面功能回归」巡检。
 *
 * 用法:
 *   KB_PASS=xxx node tools/kb_full_regression.mjs --base http://10.60.226.43:30893 \
 *       --out /tmp/kb-full-report.json [--limit 0] [--settle 1500] [--ready 25000] \
 *       [--nav client|hard]
 *
 * 导航口径（重要）:
 *   默认 **client**：用 history.pushState + popstate 触发 vue-router 客户端跳转，
 *   即真实用户点菜单的路径 ⇒ 不打服务器静态转发规则。
 *   用 page.goto 硬导航会打到后端静态转发（/audit/policy 这类两段路径在**原版**同样 404），
 *   会把「与原版一致」的行为误判成缺陷 ⇒ --nav hard 只用于单独核查静态路由。
 *
 * 判据:
 *   PASS   有数据行且无接口错误
 *   EMPTY  0 行（短窗重试一次后仍 0 行；需与原版/集群实数复核）
 *          行数口径 = **主内容区**的行（ISSUE-145：全局口径会把范围树的名称空间行
 *          数进来）；另记 pageTotal（分页「共 N 条」，跨分页总数）与 rowsAll（全局口径）。
 *   FAIL   前端路由缺失（渲染 404 页）/ 接口 4xx-5xx / 控制台 error
 *          （例外：受限集群预载名称空间被 403 属**真实权限事实**，单列 rbacDenials，
 *            不判红；见 ISSUE-143 / ISSUE-145）
 *   SLOW   耗时超阈值（默认 15s）
 *   INFRA  脚本自身异常（页面根本没打开）
 *
 * 退出码：1 = 有 FAIL
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};

const BASE = (arg('base', 'http://10.60.226.43:30893') || '').replace(
  /\/+$/,
  '',
);
const USER = arg('user', process.env.KB_USER || 'admin');
const PASS = process.env.KB_PASS || '';
const OUT = arg('out', '/tmp/kb-full-report.json');
const LIMIT = Number(arg('limit', '0'));
/** --paths a,b,c：只跑指定页面（与菜单无关）⇒ 用于「可疑页面」定点对拍。 */
const PATHS_ARG = arg('paths', '');
const SETTLE = Number(arg('settle', '1200'));
const READY = Number(arg('ready', '20000'));
const SLOW_MS = Number(arg('slow', '15000'));
const NAV = arg('nav', 'client');
const CHROME = arg(
  'exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
);
/**
 * --cluster <uid>：钉住选中的集群（前端存 localStorage['kuboard-current-cluster']）。
 * 两侧必须指向**同一个集群**，行数才可比 —— 复刻侧库里挂了 23 个集群，
 * 原版只挂了 k3s43；不钉住时两侧默认选中的集群不同 ⇒ 行数差异全是环境差，不是缺陷。
 */
const CLUSTER = arg('cluster', '');

if (!PASS) {
  console.error('!! 需要口令：KB_PASS=xxx');
  process.exit(2);
}

const consoleErrors = [];
const failedRequests = [];
let menuJson = null;

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
if (CLUSTER) {
  await page.addInitScript(
    ([key, value]) => {
      try {
        window.localStorage.setItem(key, value);
      } catch {}
    },
    ['kubuddy-current-cluster', CLUSTER],
  );
}

page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push((m.text() || '').slice(0, 200));
});
page.on('requestfailed', (r) => {
  failedRequests.push({
    kind: 'requestfailed',
    status: 0,
    url: r.url().replace(BASE, ''),
    body: (r.failure()?.errorText || '').slice(0, 120),
  });
});
page.on('response', async (res) => {
  const url = res.url();
  if (/login-menu/.test(url)) {
    try {
      menuJson = await res.json();
    } catch {}
    return;
  }
  if (res.status() < 400) return;
  let body = '';
  try {
    body = (await res.text()).slice(0, 200);
  } catch {}
  failedRequests.push({
    kind: /\/api\//.test(url) ? 'api' : 'static',
    status: res.status(),
    url: url.replace(BASE, ''),
    body,
  });
});

async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 60000 }).catch(() => {});
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(500);
    if ((await loc.inputValue().catch(() => '')) === val) return true;
  }
  return false;
}

// ── 登录 ────────────────────────────────────────────────────────────────
await page.goto(BASE + '/login', {
  waitUntil: 'domcontentloaded',
  timeout: 90000,
});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1200);
let loggedIn = false;
// 只试 2 轮：连续错误口令会触发后端「账号锁定」（maxPasswordRetryCount=5 / 锁定 60 分钟），
// 反复重试会把账号锁死，反而阻塞巡检 ⇒ 失败就退出，把账号问题留给人工处理。
for (let round = 1; round <= 2; round++) {
  await fillStable('input[type="text"], input:not([type])', USER);
  await fillStable('input[type="password"]', PASS);
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 30000 })
    .catch(() => {});
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
    .catch(() => {});
  if (!/\/login/.test(page.url())) {
    loggedIn = true;
    break;
  }
  await page.waitForTimeout(2500);
}
if (!loggedIn) {
  console.error(
    '!! 登录失败（口令不对 / 账号被锁 / 账号过期）—— 已停止，避免继续试错把账号锁死',
  );
  await browser.close();
  process.exit(3);
}
await page.waitForTimeout(3000);

// ── 菜单 ⇒ 页面路径 ───────────────────────────────────────────────────
const menus = menuJson?.data?.menus || menuJson?.data || [];
const paths = new Set();
const walk = (nodes) => {
  for (const n of nodes || []) {
    const p = typeof n?.path === 'string' ? n.path : '';
    if (
      p.startsWith('/') &&
      !p.includes(':') &&
      !/\/login|\/redirect|\/403|\/404|\/auth\/login/.test(p) &&
      p !== '/'
    ) {
      paths.add(p);
    }
    if (n?.children) walk(n.children);
  }
};
walk(menus);
let pageList = [...paths].sort();
if (PATHS_ARG) {
  pageList = PATHS_ARG.split(',')
    .map((p) => p.trim())
    .filter(Boolean);
} else if (LIMIT > 0) {
  pageList = pageList.slice(0, LIMIT);
}
console.log(
  '== 登录成功｜页面 ' +
    pageList.length +
    ' 个｜nav=' +
    NAV +
    '｜base ' +
    BASE +
    (PATHS_ARG ? '（指定清单）' : '（菜单全量）') +
    (CLUSTER ? '｜cluster=' + CLUSTER : ''),
);

// ── 逐页巡检 ───────────────────────────────────────────────────────────
// 行数判据（ISSUE-145 修复，2026-12-14）：
//   · 全局行选择器会把**范围树**（左侧名称空间树）等页面上的其它表格一起数进来 ——
//     实测 /k8s/.../validatingadmissionpolicies 页面显示「16 行」，而集群里该资源
//     **0 个对象**，那 16 行其实是范围树的 16 个名称空间；
//   · ⇒ 行数只数**主内容区**（main.el-main / main#__vben_main_content / main）内的行，
//     全局行数另存为 rowsAll（报告里可见，便于复核口径变化）；
//   · 同时读分页器的「共 N 条」（.el-pagination__total / .vxe-pager--total）：它是
//     **总条数**（跨分页），比「当前页行数」更接近集群实数 ⇒ 一并记进报告。
const ROWSEL = '.vxe-body--row, .el-table__row, tbody tr';
const MAIN_SEL = 'main.el-main, main#__vben_main_content, main';
const results = [];

/** 读主内容区的行数 / 全局行数 / 分页总条数。 */
async function readRows() {
  return page.evaluate((mainSel) => {
    const vis = (e) => !!(e.offsetParent !== null || e.getClientRects().length);
    const main = document.querySelector(mainSel) || document.body;
    const rowsSel = '.vxe-body--row, .el-table__row, tbody tr';
    const all = [...document.querySelectorAll(rowsSel)].filter(vis);
    const inMain = [...main.querySelectorAll(rowsSel)].filter(vis);
    const totals = [
      ...main.querySelectorAll('.el-pagination__total, .vxe-pager--total'),
    ]
      .filter(vis)
      .map((e) => (e.innerText || '').trim())
      .filter(Boolean);
    return { all: all.length, main: inMain.length, totals };
  }, MAIN_SEL);
}

/** 从「共 N 条」文本里取 N（取不到就返回 null）。 */
function parseTotal(text) {
  const m = /(\d[\d,]*)\s*条/.exec(String(text || ''));
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

for (const p of pageList) {
  const mark = consoleErrors.length;
  const markReq = failedRequests.length;
  const t0 = Date.now();
  let navError = '';
  if (NAV === 'hard') {
    try {
      await page.goto(BASE + p, {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });
    } catch (e) {
      navError = String(e.message || e).slice(0, 120);
    }
  } else {
    // 客户端跳转：vue-router 监听 popstate ⇒ 不打服务器静态转发
    try {
      await page.evaluate((path) => {
        window.history.pushState({}, '', path);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }, p);
    } catch (e) {
      navError = String(e.message || e).slice(0, 120);
    }
  }
  await page
    .waitForFunction(
      (sel) => {
        if (document.querySelectorAll(sel).length > 0) return true;
        const t = document.body?.innerText || '';
        return /暂无数据|暂无内容|没有数据|无数据|页面不存在/.test(t);
      },
      ROWSEL,
      { timeout: READY },
    )
    .catch(() => {});
  await page.waitForTimeout(SETTLE);

  let rows = 0;
  let rowsAll = 0;
  let hasTable = 0;
  let pageTotal = '';
  let pageTotalN = null;
  try {
    const snap = await readRows();
    rows = snap.main;
    rowsAll = snap.all;
    pageTotal = snap.totals[0] || '';
    pageTotalN = parseTotal(pageTotal);
    hasTable = await page
      .locator(
        '.vxe-header--column, thead th, .el-table__header th, .vxe-table--header',
      )
      .count();
  } catch {}
  const dur = Date.now() - t0;

  if (rows === 0) {
    await page.waitForTimeout(3000);
    try {
      const snap = await readRows();
      rows = snap.main;
      rowsAll = snap.all;
      pageTotal = snap.totals[0] || '';
      pageTotalN = parseTotal(pageTotal);
    } catch {}
  }

  const text = await page
    .locator('body')
    .innerText()
    .catch(() => '');
  const cons = consoleErrors.slice(mark);
  const reqs = failedRequests.slice(markReq);
  // ISSUE-143 / ISSUE-145：范围树对**受限集群**预载名称空间时被 apiserver 403
  // （SA 没有 cluster 级 list namespaces）—— 这是**真实的权限事实**，不是缺陷：
  //   · 前端对失败集群有 sessionStorage 级负缓存 ⇒ 每个会话只打一次、后续页面 0 次
  //     （43 实测 2026-12-14：首访一次预载打 21 条、其中这 1 条 403；再访同页 0 条）；
  //   · 但它会让「接口失败 ⇒ FAIL」把页面判红、回归门禁每轮随机红 ⇒ 这里单列成
  //     rbacDenials，不参与 FAIL 判定，但仍进报告（可追溯、可复核）。
  const isNamespaceRbacDenial = (r) =>
    r.kind === 'api' &&
    r.status === 403 &&
    /\/k8s-api\/[^/]+\/api\/v1\/namespaces/.test(r.url);
  const rbacDenials = reqs.filter(isNamespaceRbacDenial);
  const apiFails = reqs.filter(
    (r) => r.kind === 'api' && !isNamespaceRbacDenial(r),
  );
  const notFound = /页面不存在/.test(text) || /^\s*404\s*$/m.test(text);
  // 受限集群 403 的**控制台回声**（前端日志中间件会打一条 '... 403 (Forbidden)'）
  // 与上面的 rbacDenials 是同一件事 ⇒ 不判红，但仍进报告。
  const isRbacConsoleEcho = (c) =>
    rbacDenials.length > 0 && /403\s*\(Forbidden\)/.test(String(c));

  let verdict = 'PASS';
  const reasons = [];
  if (navError) {
    verdict = 'INFRA';
    reasons.push('导航失败: ' + navError);
  } else if (notFound) {
    verdict = 'FAIL';
    reasons.push('前端路由缺失：渲染 404 页（' + p + '）');
  } else if (apiFails.length) {
    verdict = 'FAIL';
    reasons.push(
      '接口失败 ' +
        apiFails.length +
        ' 处: ' +
        apiFails
          .slice(0, 3)
          .map((r) => r.status + ' ' + r.url)
          .join(' | '),
    );
  } else if (cons.filter((c) => !isRbacConsoleEcho(c)).length) {
    verdict = 'FAIL';
    reasons.push('控制台 error: ' + cons.slice(0, 2).join(' | '));
  } else if (rows === 0 && hasTable > 0) {
    // 有表格却没有数据行 ⇒ 需要与集群实数/原版对拍复核
    verdict = 'EMPTY';
    reasons.push(
      /暂无数据|暂无内容|没有数据|无数据/.test(text)
        ? '0 行（表格存在，页面显示空态）'
        : '0 行（表格存在，无空态提示）',
    );
  } else if (rows === 0) {
    // 本页就没有表格（表单页 / 容器页）⇒ 不算缺陷
    verdict = 'NOTABLE';
    reasons.push('本页无表格（表单/容器页），行数不适用');
  } else if (dur > SLOW_MS) {
    verdict = 'SLOW';
    reasons.push('耗时 ' + dur + 'ms');
  }

  const rec = {
    path: p,
    verdict,
    rows,
    rowsAll,
    pageTotal,
    pageTotalN,
    hasTable,
    dur,
    reasons,
    apiFails: apiFails.slice(0, 5),
    rbacDenials: rbacDenials.slice(0, 5),
    consoleErrors: cons.slice(0, 5),
    rbacConsoleErrors: cons.filter(isRbacConsoleEcho).slice(0, 5),
    staticFails: reqs.filter((r) => r.kind === 'static').length,
    textLen: text.length,
    sample: text.replace(/\s+/g, ' ').slice(-140),
  };
  results.push(rec);
  const tag = {
    PASS: '✓',
    EMPTY: '·',
    FAIL: '✗',
    SLOW: '~',
    INFRA: '!',
    NOTABLE: '-',
  }[verdict];
  console.log(
    '[' +
      tag +
      '] ' +
      p.padEnd(40) +
      ' rows=' +
      String(rows).padEnd(5) +
      ' total=' +
      String(pageTotalN ?? '-').padEnd(6) +
      String(dur).padStart(6) +
      'ms' +
      (reasons.length ? '  ← ' + reasons[0].slice(0, 110) : ''),
  );
}

const summary = { PASS: 0, EMPTY: 0, FAIL: 0, SLOW: 0, INFRA: 0, NOTABLE: 0 };
for (const r of results) summary[r.verdict]++;

writeFileSync(
  OUT,
  JSON.stringify(
    { base: BASE, nav: NAV, menuNodes: pageList.length, summary, results },
    null,
    1,
  ),
);

console.log('\n== 摘要 ' + JSON.stringify(summary));
const bad = results.filter(
  (r) => r.verdict === 'FAIL' || r.verdict === 'INFRA',
);
if (bad.length) {
  console.log('== FAIL/INFRA 明细：');
  for (const r of bad) {
    console.log('  [' + r.verdict + '] ' + r.path);
    for (const x of r.reasons) console.log('      ' + x);
    for (const f of r.apiFails)
      console.log(
        '      API ' +
          f.status +
          ' ' +
          f.url +
          ' :: ' +
          String(f.body).replace(/\s+/g, ' ').slice(0, 140),
      );
    for (const c of r.consoleErrors) console.log('      CONSOLE ' + c);
  }
}
const empties = results.filter((r) => r.verdict === 'EMPTY');
if (empties.length) {
  console.log('== EMPTY 清单（需与原版/集群实数复核）：');
  for (const r of empties) console.log('  ' + r.path + '  ' + r.reasons[0]);
}
console.log('报告: ' + OUT);
await browser.close();
process.exit(summary.FAIL > 0 || summary.INFRA > 0 ? 1 : 0);
