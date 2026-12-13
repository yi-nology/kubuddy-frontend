#!/usr/bin/env node
/**
 * KuBuddy —— 原版 ↔ 复刻「逐页语义指纹」采集器（43 集群 A/B 对拍用）。
 *
 * v4 口径（2026-12-07 改）：上一版把「整页 innerText」当指纹，两侧 UI 框架不同
 * （Element UI / Element Plus + vben 布局）⇒ 大量**采集噪声**：
 *   · tabs 选择器 '[class*="tab-item"]' 在复刻侧命中侧边栏菜单（且随访问页数单调增长）；
 *   · labels 选择器 '[class*="label"]' 命中表格单元格取值；
 *   · empty 选择器命中组件内部占位；
 *   · 行操作取整格 innerText ⇒ 「日志/终端 YAML 删除」vs「日志/终端YAML删除」纯属拼接差异。
 * 这一版只取**可比语义**：
 *   · 列（表头按位置保留，含复选框空列）、每行单元格（按位置）；
 *   · 行内动作：**逐个元素**取标签（不是整格文本）；
 *   · 分页：总数 / 每页条数 / 档位（数值化，不比文案）；
 *   · 工具栏按钮（排除分页器内部按钮）、页签（仅 .el-tabs__item）、表单标签、空态文案。
 *
 * 作用域对齐：--cluster-id 会拼成 ?clusterId=<id>。
 *   · 复刻：?clusterId=a1nexfdjki68 ⇒ 请求带 clusterIdNamespaces=a1nexfdjki68%2F%2A；
 *   · 原版：它的 clusterId 语义不同（传了会 0 行），故**不传**（它库里只有 k3s43）。
 *   两侧对齐后 pods 总数同为 167。
 *
 * ─────────────────────────────────────────────────────────────────────────
 * r14 合并采集器（2026-12-13）：**一次采集，同时产出两套 schema**。
 *
 * 背景：r10 用本工具（KB-CAL-1 语义指纹差 v4 的数据源），r13 换了另一套采集
 *      （表头/按钮/页签/标签集合差，KB-CAL-2），两套 schema 不兼容 ⇒ 差异计数
 *      无法跨批次相减。本工具把两套 schema **在同一次采集里同时产出**：
 *
 *   · 主文件（--out）              : r10 schema（pages 为 dict，字段名逐字沿用 r10）
 *                                   ⇒ 可直接喂给仓内未改动的 tools/kb_ab_diff.mjs
 *   · 副文件（--out + '.struct.json'）: r13 schema（pages 为 list）
 *                                   ⇒ 可直接喂给冻结版 tools/kb_diff_pages_v1.cjs
 *
 * 相对 r10 的改动（仅此四处，其余逐字沿用 r10，保证 KB-CAL-1 同口径）：
 *   1. 视口默认 1920×1080（原版 ProTable 搜索区的展开/收起是**窗口宽依赖**的）；
 *   2. 新增 dismissToast()：点掉原版左下角「检测到新版本」提示（它遮住缩放控件）；
 *   3. 新增结构集合抽取 → snap.struct（供 KB-CAL-2）；
 *   4. 新增 --creds 文件读口令（口令不落命令行）。
 *
 * 用法:
 *   node tools/kb_capture_r14.cjs --base http://10.10.10.23:30896 \
 *     --side orig --creds /path/to/creds.env --out /tmp/r14-orig.json \
 *     --paths-file /path/to/ab-paths-r10.txt
 */
import { writeFileSync, readFileSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = (arg('base', 'http://127.0.0.43:30893') || '').replace(/\/$/, '');
const SIDE = arg('side', 'mine');
/**
 * 凭据文件解析（KEY=VALUE 行）。
 *
 * ⚠️ 口令轮换过，默认口令已失效（2026-12-13 实测 /api/login 返回 401
 * 「用户名或密码错误」）⇒ 必须传 --creds；口令走文件而不是命令行，
 * 不进 shell 历史、不进 ps 输出。
 */
function parseCreds(f) {
  const o = {};
  try {
    for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) o[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch {}
  return o;
}
const OUT = arg('out', '');
const PATHS_ARG = arg('paths', '');
/** 页面清单文件（逗号分隔的一行）—— 本批用 evidence/ab-paths-r10.txt（86 条，与 r10 同清单）。 */
const PATHS_FILE = arg('paths-file', '');
/** 凭据文件（KEY=VALUE 行）—— 口令不落命令行、不进 shell 历史。 */
const CREDS_FILE = arg('creds', '');
const _creds = CREDS_FILE ? parseCreds(CREDS_FILE) : {};
const USER = arg('user', _creds.KUBUDDY_ADMIN_USER || 'admin');
const PASS = arg(
  'pass',
  process.env.KB_PASS || _creds.KUBUDDY_ADMIN_PASSWORD || '',
);
const LIMIT = Number(arg('limit', '0'));
/** 集群作用域（钉到某个集群，避免两侧范围不同导致行数不可比）。 */
const CLUSTER_ID = arg('cluster-id', '');
/** 免鉴权页（登录页等），不登录。 */
const NO_LOGIN = process.argv.includes('--no-login');
/** 单页落定等待上限（ms）。 */
const SETTLE_MS = Number(arg('settle', '7000'));
/** 每页导航后的基础等待（ms）。复刻端 vxe-table 异步渲染，600ms 不够 ⇒ ≥2000ms。 */
const NAV_WAIT = Number(arg('navwait', '2000'));
/** 每页最多采几行单元格。 */
const MAX_ROWS = Number(arg('maxrows', '10'));
/**
 * 判「列表为空」前等首屏数据行的上限（ms）。
 *
 * ⚠️ E10 / E11（2026-12-09 20 环境）：慢链路首屏可能 30s+ 才出数据行，早采会得到
 * 「0 行」的假差（复刻 secrets 页 02:10 采空、03:12 复采有数据；namespaces 与
 * resource.k8s.io ×4 则是**两侧真的 0 行**）。⇒ 必须等数据行或超时后再判空。
 */
const ROW_WAIT = Number(arg('rowwait', '30000'));
/**
 * 不点开分页下拉读档位（默认点）。
 *
 * ⚠️ 全量跑必须开：归档时 202 页 ×「点下拉 + 等 700ms」把原版侧一轮推到 3600s 超时被杀，
 *    一个文件都没落。开了之后档位从**已渲染的分页器文案**推断（见 pagerNumbers）。
 */
const NO_PAGER_OPTS = process.argv.includes('--no-pageropts');
/** 指定浏览器可执行文件（本机 playwright 的 headless shell 缺失时用系统 Chrome）。 */
const EXE = arg('exe', '');
/**
 * 浏览器通道。
 *
 * ⚠️ 本仓的 playwright 没下过 chromium（playwright install 没跑过）⇒ 必须走
 *    channel:'chrome'（用系统已装的 Google Chrome），否则启动即报
 *    「Looks like Playwright was just installed or updated」。
 */
const CHANNEL = arg('channel', 'chrome');
/**
 * 硬导航模式：每页都用 page.goto 整页重载（不软跳）。
 *
 * ⚠️ 软导航会把**上一页残留的 UI 状态**带进下一页：实测原版的
 *    /auth/users、/auth/roles、/500、/agent-change-plans、/profile/mfa、/layout
 *    在软导航下被采到「详情抽屉打开」态（toolbar = 详情/重新加载、0 行、无表头）
 *    ⇒ 被误判成结构差异。r13 采集器每页前先回首页重载，正是因此没有这个假差。
 */
const HARDNAV = process.argv.includes('--hardnav');
/** 视口宽（px）—— 原版按窗口宽断点收起筛选区 ⇒ 1440 / 1920 两态必须分别采。 */
const WIDTH = Number(arg('width', '1920'));
/** 视口高（px）。 */
const HEIGHT = Number(arg('height', '1080'));
/**
 * 登录等待上限（ms）。
 *
 * ⚠️ 2026-12-11：10.10.10.x 链路下单 GET 可到 3.5s、登录页表单要 30s+ 才渲染，
 *    固定 90s 会在慢链路下把「两侧都超时」误报成登录失败（两侧同时报同样的错 ⇒ 链路问题）。
 */
const LOGIN_TIMEOUT = Number(arg('logintimeout', '180000'));
/** 登录重试次数（链路抖动时重跑一次整段登录）。 */
const LOGIN_RETRIES = Number(arg('loginretries', '2'));

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
  ...(CHANNEL ? { channel: CHANNEL } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: WIDTH, height: HEIGHT },
  locale: 'zh-CN',
  extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
});
const page = await ctx.newPage();

const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
});

const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();

async function setLangZh() {
  await page
    .evaluate(() => {
      try {
        localStorage.setItem('kuboard-global.language', 'zh');
      } catch {}
    })
    .catch(() => {});
}

async function login() {
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
    .catch(() => {});
  await page
    .evaluate(() => {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {}
    })
    .catch(() => {});
  // 慢链路（10.10.10.x 单 GET 可到 3.5s+）：goto 默认 30s 会整段超时 ⇒ 加宽并容错，
  // 由后面的密码框 waitFor(90s) 兜底判断页面是否真的起来。
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
    .catch(() => {});
  await page.waitForTimeout(800);
  await setLangZh();
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1200);

  // 20 环境实测：前端分包在家庭链路上要 ~30s 才把登录表单渲染出来
  // ⇒ 先显式等密码框可见，再填（固定 20s 的 fill 超时会误判成「登录失败」）。
  await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: LOGIN_TIMEOUT });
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
  // 原版（Java）首屏比复刻慢，固定 2.5s 会在旧口令/慢节点上误判失败 ⇒ 等 URL 真的离开 /login。
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
  if (/\/login/.test(page.url())) {
    const hint = await page
      .locator('.el-message, .el-form-item__error, [class*="error"]')
      .first()
      .innerText()
      .catch(() => '');
    throw new Error(
      '登录失败，仍停在 /login' + (hint ? '：' + norm(hint).slice(0, 120) : ''),
    );
  }
}

/**
 * 当前是否被踢回登录页。
 *
 * 原版 / 复刻的 login-config 都是 allowMultipleLogins: false
 * => 同一个 admin 账号在别处登录一次，这边立刻被踢回 /login?to=...
 *    （并行会话的活体探针就是这种情况）。不检测的话，采集会把登录页
 *    当成目标页采下来 => 整页 rows=0 / th=0 的**采集侧假差**。
 */
async function atLogin() {
  // ⚠️ 判据只认**路由**：被踢回登录时路由会变成 /login?to=…
  //    早先还顺带查了「页面上有没有 password 输入框」，结果把
  //    /config/systemconfigs 误判成被踢（该页表单里有口令类输入框）
  //    ⇒ 该页连续 7 次采不到。**不能**用页面内容判登录态。
  return await page
    .evaluate(() => {
      const p = location.pathname;
      return p === '/login' || p.startsWith('/login');
    })
    .catch(() => false);
}

/**
 * 点掉原版左下角「检测到新版本」提示。
 *
 * ⚠️ 它**浮在左下角**，正好盖住 /k8s/resource-map 的缩放控件 ⇒ 不点掉就会把
 * 「缩放控件缺失/多出」判成假差（r13 实测踩到）。
 * 优先点「忽略此版本」；点不到就把提示节点整体摘掉（兜底）。
 */
async function dismissToast() {
  const how = await page
    .evaluate(() => {
      const vis = (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const hit = [...document.querySelectorAll('a,button,span,p,div')]
        .filter((e) => (e.innerText || '').trim() === '忽略此版本')
        .filter(vis)
        .pop();
      if (hit) {
        hit.click();
        return 'clicked';
      }
      const nodes = [
        ...document.querySelectorAll('.el-notification, .el-message'),
      ].filter((e) => /检测到新版本/.test(e.innerText || ''));
      nodes.forEach((n) => n.remove());
      return nodes.length ? 'removed' : 'none';
    })
    .catch(() => 'none');
  await page.waitForTimeout(400);
  return how;
}

/** 取运行时路由表（vue-router），root 元素 id 两边不同 ⇒ 扫描 __vue_app__。 */
async function runtimeRoutes() {
  return await page.evaluate(() => {
    const roots = [...document.querySelectorAll('*')].filter(
      (el) => el.__vue_app__ && el.__vue_app__.config,
    );
    const set = new Set();
    for (const el of roots) {
      const r = el.__vue_app__.config.globalProperties.$router;
      if (!r) continue;
      for (const rt of r.getRoutes()) {
        const p = rt.path;
        if (!p || p.includes(':')) continue;
        if (p.includes('*')) continue;
        set.add(p);
      }
    }
    return [...set].sort();
  });
}

/** 客户端路由跳转（不重下 JS/CSS）+ 落定判定。 */
async function nav(path) {
  // 硬导航：整页重载 ⇒ 页面状态干净，不带上一页残留。
  if (HARDNAV) {
    await page
      .goto(BASE + path, { waitUntil: 'domcontentloaded' })
      .catch(() => {});
    await page.waitForTimeout(NAV_WAIT);
    await settlePage();
    return;
  }
  // 软导航可能「push 成功但渲染失败」或被守卫改写路由（复刻端实测：/auth/users 采到首页表格）。
  // 判据取两条：push 是否被拒 + 落点 currentRoute 是否真的是目标路径；不满足就走硬导航。
  const res = await page.evaluate(async (p) => {
    const el = [...document.querySelectorAll('*')].find(
      (x) => x.__vue_app__ && x.__vue_app__.config,
    );
    const r = el && el.__vue_app__.config.globalProperties.$router;
    if (!r) return { ok: false, why: 'no-router' };
    try {
      // 2026-12-12 r12 实测：某些路由守卫会 await 慢接口，r.push 永不 resolve ⇒
      // page.evaluate 永久挂起（10 页跑了 16 分钟还没写完）。加 8s 超时回退硬导航。
      const pushed = await Promise.race([
        r.push(p).then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 8000)),
      ]);
      if (!pushed) return { ok: false, why: 'push-timeout' };
    } catch (e) {
      return { ok: false, why: 'push-rejected:' + String(e).slice(0, 80) };
    }
    const cur = String(r.currentRoute.value.path || '').replace(/\/$/, '');
    const want = String(p).replace(/\/$/, '');
    return { ok: cur === want, why: 'at:' + cur };
  }, path);
  if (!res.ok)
    await page
      .goto(BASE + path, { waitUntil: 'domcontentloaded' })
      .catch(() => {});
  await page.waitForTimeout(NAV_WAIT);
  await settlePage();
  // 软导航在复刻端有时不触发目标页渲染 ⇒ 采到空壳页 ⇒ 退回硬导航重采一次。
  // 「渲染出来了吗」的判据：表头 > 0 **或** 主区域已有正文。
  // ⚠️ 只看 th 会把**无表格的表单页**（settings/support、cluster/clusters/create 等）
  //    误判成没渲染 ⇒ 白白多做一次硬导航（多耗 ~8s/页）。
  const rendered = await page.evaluate(() => {
    if (document.querySelectorAll('th').length > 0) return true;
    const m = document.querySelector(
      'main.el-main, main#__vben_main_content, main',
    );
    return !!m && (m.innerText || '').trim().length > 50;
  });
  if (!rendered) {
    await page
      .goto(BASE + path, { waitUntil: 'domcontentloaded' })
      .catch(() => {});
    await page.waitForTimeout(NAV_WAIT);
    await settlePage();
  }
  const want = path.replace(/\/$/, '') || '/';
  for (let i = 0; i < 40; i++) {
    const cur = await page.evaluate(() => location.pathname);
    if (cur.replace(/\/$/, '') === want) break;
    await page.waitForTimeout(100);
  }
}

/**
 * 等首屏数据行（E10 / E11）。
 *
 * 返回 { rows, waitedMs, timedOut }：rows>0 即首屏已出数据；timedOut=true 且 rows=0
 * 才允许判「列表为空」，并且必须结合空态文案 / 分页文案复核（两侧都 0 行才是真的一致）。
 */
async function waitForRows(maxWait = ROW_WAIT) {
  const t0 = Date.now();
  const count = () =>
    page.evaluate(
      () =>
        [
          ...document.querySelectorAll(
            '.vxe-body--row, .el-table__body-wrapper .el-table__row, .el-table__row',
          ),
        ].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }).length,
    );
  for (;;) {
    const n = await count().catch(() => 0);
    if (n > 0) return { rows: n, waitedMs: Date.now() - t0, timedOut: false };
    if (Date.now() - t0 >= maxWait)
      return { rows: 0, waitedMs: Date.now() - t0, timedOut: true };
    await page.waitForTimeout(500);
  }
}

/** 落定判定：等表格出现且正文文本连续两次采样不再变化（最多 maxWait ms）。 */
async function settlePage(maxWait = 6000) {
  const deadline = Date.now() + maxWait;
  let last = -1;
  let stable = 0;
  while (Date.now() < deadline) {
    const st = await page.evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const th = [...document.querySelectorAll('th')].filter(vis).length;
      return { th, len: (document.body.innerText || '').length };
    });
    if (st.th > 0 && st.len === last) {
      stable += 1;
      if (stable >= 2) return true;
    } else {
      stable = 0;
    }
    last = st.len;
    await page.waitForTimeout(300);
  }
  return false;
}

/** 采一页语义指纹（两侧同一套选择器 ⇒ 可比）。 */
async function snapshot() {
  return await page.evaluate((maxRows) => {
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const inPager = (el) =>
      !!el.closest('.el-pagination, .vxe-pager, [class*="pagination"]');

    // ⚠️ vxe 的固定列会在 DOM 里**再渲染一整份表**（.vxe-table--fixed-left-wrapper /
    //    --fixed-right-wrapper）⇒ 行数、表头、分页文案都会被数两遍。
    //    实测（2026-12-10，20 环境）：复刻侧 nodes 记 14 行 / 原版 7 行，pager 文案也出现两遍。
    //    采集口径：固定列副本整体排除，只算主表。
    const FIXED_CLONE =
      '.vxe-table--fixed-left-wrapper, .vxe-table--fixed-right-wrapper';
    const notClone = (el) => !el.closest(FIXED_CLONE);

    // 表头：保留空列（复选框列），按位置对齐
    const headerRaw = [...document.querySelectorAll('th')]
      .filter(vis)
      .filter(notClone)
      .map(T);

    // 数据行：排除 Element UI 固定列（fixed-right 是另一张表，会整份重复）
    const rowEls = [
      ...document.querySelectorAll(
        '.vxe-body--row, .el-table__body-wrapper .el-table__row, .el-table__row',
      ),
    ]
      .filter(vis)
      .filter(notClone)
      .filter(
        (el) =>
          !el.closest(
            '.el-table__fixed, .el-table__fixed-right, .el-table__fixed-left',
          ),
      );

    const rows = rowEls
      .slice(0, maxRows)
      .map((r) => [...r.querySelectorAll('td')].map(T));
    const rowCount = rowEls.length;

    // 表头排序（差异 C2 口径）：与 headerRaw 同序（同一个 th 序列）⇒ 按位置一一对应。
    //   sortBtn   —— 表头里有 button / [role=button]（原版 Element Plus 是 button）
    //   sortIcon  —— 有排序图标（.caret-wrapper / vxe 的 .vxe-cell--sort）
    //   ariaSort  —— th[aria-sort]
    //   sortLabel —— 排序控件的 aria-label（原版是「按 {列名} 排序」）
    const headerSort = [...document.querySelectorAll('th')]
      .filter(vis)
      .filter(notClone)
      .map((th) => {
        const icon = th.querySelector('.vxe-cell--sort, .caret-wrapper');
        const btn = th.querySelector('button, [role="button"]');
        const ctl = icon || btn;
        return {
          sortBtn: !!btn,
          sortIcon: !!icon,
          ariaSort: th.getAttribute('aria-sort') || '',
          sortLabel: (ctl && ctl.getAttribute('aria-label')) || '',
        };
      });

    // 行展开（差异 C1 / E2 口径）：按**数量 + 类名**比，不按文本比。
    //   复刻 vxe 展开按钮无文本无 aria-label ⇒ 旧口径 `if (!label) continue` 会把它整个丢掉，
    //   判成「仅原版有」。这里同时留 expandLabels 供可访问性对拍。
    const expandEls = [
      ...document.querySelectorAll(
        '.el-table__expand-icon, .vxe-table--expand-btn, .vxe-cell--expand-btn',
      ),
    ].filter(vis);
    const expandCount = expandEls.length;
    const expandLabels = expandEls
      .map((el) =>
        (el.getAttribute('aria-label') || el.getAttribute('title') || '')
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .filter(Boolean);

    // 单元格可点性（差异 E12 / B8 口径）：判据必须是 **a 或 button**（或 role=button）。
    //   ⚠️ 只查 a 会把原版 `button.el-button.is-link.text-mono.kb-object-name`（名称列）
    //      与 HPA「Reference」单元格误判成「不可点」。
    const cellLinks = rowEls.slice(0, maxRows).map((r) =>
      [...r.querySelectorAll('td')].map((td) => ({
        t: T(td),
        link: !!td.querySelector('a, button, [role="button"]'),
      })),
    );

    // 行内动作：只取动作格里的**单个可点元素**（逐个标签），不取整格文本
    const rowActions = rowEls.slice(0, maxRows).map((r) => {
      const tds = r.querySelectorAll('td');
      const cell = tds[tds.length - 1];
      if (!cell) return [];
      // 原版动作是 <a>/<button>；复刻是 span.link（同一语义、不同标签）⇒ 一起取，
      // 否则「动作差异」全是标签名带来的假差（2026-12-08 在 20 实测确认）。
      return [...cell.querySelectorAll('a, button, [role="button"], .link')]
        .filter(vis)
        .map(T)
        .filter(Boolean);
    });

    const pagerText = [
      // ⚠️ 必须带上复刻的『.table-pager』：复刻直连族页脚是 div.table-pager（写「已加载 N 条」），
      //    类名里没有 "pagination" ⇒ 只按 [class*="pagination"] 取会漏掉它，表现为
      //    「原版 已加载 N 条 / 复刻 空」的假差（2026-12-07 全量对拍踩到，141 页假差即此项）。
      ...document.querySelectorAll(
        '.table-pager, .el-pagination, .vxe-pager, [class*="pagination"]',
      ),
    ]
      .filter(vis)
      // 外层容器（复刻的 .table-pager 里套着 el-pagination）不再重复计数：
      // 否则同一段分页文案会出现两遍，表现为「pagerText 有差异」的假差。
      .filter((el) => !el.querySelector('.el-pagination, .vxe-pager'))
      .map(T)
      .filter(Boolean)
      .join(' | ');

    // 工具栏按钮：排除分页器内部的按钮（两侧分页器 DOM 不同）
    const toolbar = [
      ...document.querySelectorAll('button, a.el-button, .el-button'),
    ]
      .filter(vis)
      .filter((el) => !inPager(el))
      // 排除**表格行内动作**与**弹层/引导**里的按钮：原版行内动作是 <button>，
      // 混进工具栏会把「编辑/重置密码/删除」误报成工具栏差异（2026-12-08 实测确认）。
      // 排除**整个表格区域**：原版在窄视口下会把固定列克隆成另一份表格，
      // 行内动作会同时出现在克隆里（closest('tr') 判不到），只排 tbody/tr 不够。
      .filter((el) => !el.closest('.el-table, .vxe-table'))
      // ⚠️ 不能用 [class*="tip"]：Element Plus 给带 tooltip 的按钮加
      // `el-tooltip__trigger`，那样会把整条工具栏都排除掉（2026-12-08 实测踩到）。
      .filter(
        (el) =>
          !el.closest(
            '.el-dialog, .el-message-box, .el-popover, [class*="guide"], [class*="onboard"], [class*="tour"]',
          ),
      )
      .map(T)
      .filter(Boolean);

    const tabs = [...document.querySelectorAll('.el-tabs__item')]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    // 表单标签（差异 E3 口径）：除了 .el-form-item__label，还要采复刻侧历史遗留的
    //   span.search-label（license 搜索区）/ div.info-label（profile 字段），
    //   否则会把「标签齐全」判成「缺筛选区 / 缺 10 个字段」的假差。
    const formLabels = [
      ...document.querySelectorAll(
        '.el-form-item__label, span.search-label, div.info-label',
      ),
    ]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    const emptyState = [...document.querySelectorAll('.el-empty__description')]
      .filter(vis)
      .map(T)
      .filter(Boolean);

    return {
      headerRaw,
      headers: headerRaw.filter(Boolean),
      headerSort,
      expandCount,
      expandLabels,
      rowCount,
      rows,
      cellLinks,
      rowActions,
      pagerText,
      toolbar,
      tabs,
      formLabels,
      emptyState,
      url: location.pathname + location.search,
      title: document.title,
      textLen: (document.body.innerText || '').length,
    };
  }, MAX_ROWS);
}

/** 分页数值化：总数 / 每页条数 / 档位（只比数值，不比文案）。 */
async function pagerNumbers() {
  const text = await page
    .evaluate(() => {
      const el = document.querySelector(
        '.el-pagination, .vxe-pager, [class*="pagination"]',
      );
      return el
        ? (el.innerText || el.textContent || '').replace(/\s+/g, ' ')
        : '';
    })
    .catch(() => '');
  const total = Number(
    (text.match(/共\s*([\d,]+)\s*条/) || [])[1]?.replace(/,/g, '') ?? -1,
  );
  const size = Number((text.match(/([\d]+)\s*条\s*\/\s*页/) || [])[1] ?? -1);
  let options = [];
  if (NO_PAGER_OPTS) {
    // 从文案推断档位：原版/复刻的分页器都会把「N条/页」渲染出来 ⇒ 至少能拿到当前档位。
    // 完整档位列表需要点开下拉，全量跑时不值这个代价（子集跑时再开）。
    return {
      total,
      pageSize: size,
      pageSizeOptions: size > 0 ? [size] : [],
    };
  }
  try {
    const sel = page
      .locator('.el-pagination .el-select, .el-pagination [class*="size"]')
      .first();
    if (await sel.count()) {
      await sel.click({ timeout: 5000 });
      await page.waitForTimeout(700);
      options = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.el-select-dropdown__item, li[role="option"]',
          ),
        ]
          .filter((e) => e.getBoundingClientRect().width > 0)
          .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
          .map((s) => Number((s.match(/([\d]+)/) || [])[1] ?? -1))
          .filter((n) => n > 0),
      );
    }
  } catch {
    options = [];
  }
  return {
    total,
    pageSize: size,
    pageSizeOptions: [...new Set(options)].sort((a, b) => a - b),
  };
}

/**
 * 结构集合抽取（KB-CAL-2「结构集合差 v1」的数据源）。
 *
 * 选择器与作用域（main.el-main / main#__vben_main_content / main）**逐字沿用
 * r13 采集器 tools/kb_capture2.cjs** ⇒ 本批产出与 r13 同口径可比。
 * 注意：它与 r10 采集器的 r10 字段抽取是**两套独立选择器**（r10 取全文档 + 排除
 * vxe 固定列克隆；r13 取 main 内可见元素），两者并存不冲突。
 */
async function structSnapshot() {
  return await page.evaluate(() => {
    const norm = (s) => {
      let t = String(s || '');
      const NL = String.fromCharCode(10),
        CR = String.fromCharCode(13),
        TB = String.fromCharCode(9);
      t = t.split(NL).join(' ').split(CR).join(' ').split(TB).join(' ');
      while (t.indexOf('  ') >= 0) t = t.split('  ').join(' ');
      return t.trim();
    };
    const vis = (el) => {
      if (!el) return false;
      const st = getComputedStyle(el);
      if (
        !st ||
        st.display === 'none' ||
        st.visibility === 'hidden' ||
        st.opacity === '0'
      )
        return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const main =
      document.querySelector('main.el-main, main#__vben_main_content, main') ||
      document.body;
    const uniq = (a) => {
      const s = [];
      const seen = new Set();
      for (const x of a) {
        const t = norm(x);
        if (t && !seen.has(t)) {
          seen.add(t);
          s.push(t);
        }
      }
      return s;
    };
    const inMain = (sel) => [...main.querySelectorAll(sel)].filter(vis);
    const th = uniq(inMain('th, .vxe-header--column').map((e) => e.innerText));
    const rowEls = inMain('.el-table__row, .vxe-body--row');
    const rows = rowEls.length;
    const firstRow = rowEls.length
      ? [...rowEls[0].querySelectorAll('td')].map((td) => norm(td.innerText))
      : [];
    const totalText = uniq(
      inMain('.el-pagination__total, .vxe-pager--total').map(
        (e) => e.innerText,
      ),
    ).join(' | ');
    const buttons = uniq(inMain('button').map((e) => e.innerText));
    const tabs = uniq(
      inMain('.el-tabs__item, [role="tab"]').map((e) => e.innerText),
    );
    const labels = uniq(inMain('[class*="label"]').map((e) => e.innerText))
      .filter((t) => t.length <= 40)
      .slice(0, 200);
    const placeholders = uniq(
      inMain('input').map((e) => e.getAttribute('placeholder')),
    ).slice(0, 60);
    const emptyText = uniq(
      inMain('.el-empty__description, .el-empty').map((e) => e.innerText),
    ).join(' | ');
    const cards = uniq(
      inMain('.el-card__header, h1, h2, h3, h4').map((e) => e.innerText),
    )
      .filter((t) => t.length <= 60)
      .slice(0, 40);
    const texts = [];
    const walk = (el, depth) => {
      if (depth > 40 || !el) return;
      for (const c of el.children) {
        const tag = c.tagName.toLowerCase();
        if (['script', 'style', 'noscript', 'template', 'svg'].includes(tag))
          continue;
        if (!vis(c)) continue;
        let own = '';
        for (const n of c.childNodes)
          if (n.nodeType === 3) own += n.textContent;
        own = norm(own);
        if (own) texts.push(tag + '|' + own);
        walk(c, depth + 1);
      }
    };
    walk(main, 0);
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    };
    const thEl = main.querySelector('th');
    const rowEl = rowEls[0];
    const cs = rowEl
      ? getComputedStyle(rowEl.querySelector('td') || rowEl)
      : null;
    return {
      url: location.pathname + location.search,
      is404: /页面不存在|Not Found/i.test(
        (document.body.innerText || '').slice(0, 400),
      ),
      th,
      rows,
      firstRow,
      totalText,
      buttons,
      tabs,
      labels,
      placeholders,
      emptyText,
      cards,
      texts: texts.slice(0, 420),
      metrics: {
        main: rect(main),
        th: rect(thEl),
        row: rect(rowEl),
        rowFont: cs ? cs.fontSize : '',
        bodyFont: getComputedStyle(document.body).fontSize,
      },
      bodyLen: (document.body.innerText || '').length,
    };
  });
}

/** 等页面落定：两次采样一致即认为稳定。 */
async function settled() {
  const deadline = Date.now() + SETTLE_MS;
  let prev = null;
  let cur = null;
  while (Date.now() < deadline) {
    cur = await snapshot();
    const sig = JSON.stringify([
      cur.headerRaw,
      cur.rowCount,
      cur.toolbar,
      cur.tabs,
      cur.textLen,
    ]);
    if (prev === sig) break;
    prev = sig;
    await page.waitForTimeout(250);
  }
  cur = cur || (await snapshot());
  cur.pager = await pagerNumbers();
  return cur;
}

const result = {
  side: SIDE,
  base: BASE,
  capturedAt: new Date().toISOString(),
  /** 采集参数（差报口径之外的**采集条件**）—— 报告里要能说清「这一批是怎么采的」。 */
  capture: {
    tool: 'kb_capture_r14.mjs',
    viewport: { width: WIDTH, height: HEIGHT },
    settleMs: SETTLE_MS,
    navWaitMs: NAV_WAIT,
    rowWaitMs: ROW_WAIT,
    maxRows: MAX_ROWS,
    lang: 'zh',
    toastDismissed: true,
    schemas: ['r10(dict)', 'r13(list)'],
  },
  routes: [],
  pages: {},
};

/**
 * 落盘：主文件 = r10 schema（KB-CAL-1 的输入），副文件 = r13 schema（KB-CAL-2 的输入）。
 * 两者来自**同一次采集**，所以两套口径的计数互相可比，也各自与历史批次可比。
 */
function writeOutputs() {
  if (!OUT) return;
  writeFileSync(OUT, JSON.stringify(result, null, 1));
  const pages = Object.entries(result.pages).map(([path, s], i) => ({
    idx: i + 1,
    path,
    ...(s && s.struct
      ? s.struct
      : {
          url: path,
          is404: false,
          th: [],
          rows: 0,
          firstRow: [],
          totalText: '',
          buttons: [],
          tabs: [],
          labels: [],
          placeholders: [],
          emptyText: '',
          cards: [],
          texts: [],
          metrics: {},
          bodyLen: 0,
        }),
  }));
  writeFileSync(
    OUT + '.struct.json',
    JSON.stringify(
      { base: BASE, tag: SIDE, at: result.capturedAt, routesErr: '', pages },
      null,
      1,
    ),
  );
}

try {
  let routes = [];
  if (NO_LOGIN) {
    await page
      .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
      .catch(() => {});
    await setLangZh();
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(1200);
    console.error('[' + SIDE + '] 免登录模式');
  } else {
    // 链路抖动时重跑整段登录（两侧同时报同一个错 ⇒ 多半是链路，不是口令）。
    let after = '';
    let lastErr;
    for (let attempt = 1; attempt <= Math.max(1, LOGIN_RETRIES); attempt++) {
      try {
        after = await login();
        lastErr = undefined;
        break;
      } catch (error) {
        lastErr = error;
        console.error(
          '[' +
            SIDE +
            '] 登录第 ' +
            attempt +
            '/' +
            LOGIN_RETRIES +
            ' 次失败：' +
            (error?.message ?? error),
        );
        await page.waitForTimeout(3000);
      }
    }
    if (lastErr) throw lastErr;
    console.error('[' + SIDE + '] 登录成功 → ' + after);
    // 登录后首页就会弹「检测到新版本」提示 ⇒ 先点掉。
    await dismissToast();
    routes = await runtimeRoutes();
    console.error('[' + SIDE + '] 运行时路由 ' + routes.length + ' 条');
  }

  let paths = PATHS_ARG
    ? PATHS_ARG.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : PATHS_FILE
      ? readFileSync(PATHS_FILE, 'utf8')
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : NO_LOGIN
        ? []
        : routes;
  if (LIMIT) paths = paths.slice(0, LIMIT);
  result.routes = routes;

  let i = 0;
  for (const p of paths) {
    i++;
    consoleErrors.length = 0;
    try {
      const target = CLUSTER_ID
        ? p + '?clusterId=' + encodeURIComponent(CLUSTER_ID)
        : p;
      // 自愈重试：被别的会话顶掉（/login）⇒ 重登后重采本页，最多 4 次。
      // ⚠️ 采集期异常也要重试：「Execution context was destroyed」= 采集中页面被
      //    导航掉（重登录 / 路由守卫跳转）⇒ 瞬时错误，不该直接判该页失败。
      let snap = null;
      let lastErr = '';
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          await nav(target);
          if (await atLogin()) {
            console.error(
              '[' +
                SIDE +
                '] 会话被顶掉(/login) ⇒ 重登后重采 ' +
                p +
                ' 第 ' +
                attempt +
                ' 次',
            );
            await login();
            continue;
          }
          // 点掉原版左下角「检测到新版本」提示（遮住缩放控件 ⇒ 假差）。
          await dismissToast();
          const rowWait = await waitForRows();
          const s2 = await settled();
          s2.rowWait = rowWait;
          s2.errors = consoleErrors.slice(0, 3);
          s2.struct = await structSnapshot();
          if (await atLogin()) {
            console.error('[' + SIDE + '] 采集中被顶掉 ⇒ 重试 ' + p);
            continue;
          }
          snap = s2;
          break;
        } catch (e) {
          lastErr = String((e && e.message) || e).slice(0, 200);
          console.error(
            '[' +
              SIDE +
              '] 采 ' +
              p +
              ' 异常（第 ' +
              attempt +
              ' 次）：' +
              lastErr.slice(0, 90),
          );
          await page.waitForTimeout(1500);
        }
      }
      result.pages[p] = snap || {
        error: lastErr || 'capture-failed-after-retries',
      };
    } catch (e) {
      result.pages[p] = { error: String(e).slice(0, 200) };
    }
    // 逐页落盘：全量跑会被后台任务超时杀掉，只在结尾写一次 ⇒ 一个文件都不剩（已踩过）。
    // 每 10 页写一次，代价可忽略，被杀后还能拿到大部分结果。
    if (OUT && i % 10 === 0) {
      writeOutputs();
    }
    if (i % 20 === 0) console.error('[' + SIDE + '] ' + i + '/' + paths.length);
  }
  if (OUT) {
    writeOutputs();
    console.error(
      '[' + SIDE + '] 已写出 ' + OUT + ' + ' + OUT + '.struct.json',
    );
  }
} catch (e) {
  console.error('[' + SIDE + '] 失败：' + String(e).slice(0, 300));
  process.exitCode = 1;
} finally {
  await browser.close();
}
