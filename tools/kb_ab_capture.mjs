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
 * 用法:
 *   node tools/kb_ab_capture.mjs --base http://10.60.226.43:30895 \
 *     --side orig --user admin --pass 'xxx' --out /tmp/orig.json [--paths a,b]
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = (arg('base', 'http://127.0.0.43:30893') || '').replace(/\/$/, '');
const SIDE = arg('side', 'mine');
const USER = arg('user', 'admin');
const PASS = arg('pass', process.env.KB_PASS || '');
const OUT = arg('out', '');
const PATHS_ARG = arg('paths', '');
const LIMIT = Number(arg('limit', '0'));
/** 集群作用域（钉到某个集群，避免两侧范围不同导致行数不可比）。 */
const CLUSTER_ID = arg('cluster-id', '');
/** 命名空间作用域（按页面读 ?namespace= 的路由，如 /helm/releases/list）。 */
const NAMESPACE = arg('namespace', '');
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
/** 视口宽（px）—— 原版按窗口宽断点收起筛选区 ⇒ 1440 / 1920 两态必须分别采。 */
const WIDTH = Number(arg('width', '1440'));
/** 视口高（px）。 */
const HEIGHT = Number(arg('height', '900'));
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
  const rendered = await page.evaluate(
    () => document.querySelectorAll('th').length > 0,
  );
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

    // 固定右列克隆（vxe fixed:'right'，如 /helm/releases/list 的操作列）：按钮/可点控件
    // 只渲染在 `.vxe-table--fixed-right-wrapper` 的行克隆里，主表对应 td 是空占位；
    // rowEls 为防重复计数已排除克隆 ⇒ 这里按行序号回退到克隆同行取可点性与动作。
    const fixedRightRows = [
      ...document.querySelectorAll(
        '.vxe-table--fixed-right-wrapper .vxe-body--row',
      ),
    ].filter(vis);

    // 单元格可点性（差异 E12 / B8 口径）：判据必须是 **a 或 button**（或 role=button）。
    //   ⚠️ 只查 a 会把原版 `button.el-button.is-link.text-mono.kb-object-name`（名称列）
    //      与 HPA「Reference」单元格误判成「不可点」。
    const cellLinks = rowEls.slice(0, maxRows).map((r, idx) => {
      const tds = [...r.querySelectorAll('td')];
      const cloneTds = fixedRightRows[idx]
        ? [...fixedRightRows[idx].querySelectorAll('td')]
        : [];
      const offset = tds.length - cloneTds.length;
      return tds.map((td, j) => {
        const cloneTd =
          offset >= 0 && j >= offset ? cloneTds[j - offset] : null;
        return {
          t: T(td),
          link:
            !!td.querySelector('a, button, [role="button"]') ||
            !!(cloneTd && cloneTd.querySelector('a, button, [role="button"]')),
        };
      });
    });

    // 行内动作：只取动作格里的**单个可点元素**（逐个标签），不取整格文本
    const pickActions = (el) =>
      el
        ? [...el.querySelectorAll('a, button, [role="button"], .link')]
            .filter(vis)
            .map(T)
            .filter(Boolean)
        : [];
    const rowActions = rowEls.slice(0, maxRows).map((r, idx) => {
      const tds = r.querySelectorAll('td');
      const cell = tds[tds.length - 1];
      // 原版动作是 <a>/<button>；复刻是 span.link（同一语义、不同标签）⇒ 一起取，
      // 否则「动作差异」全是标签名带来的假差（2026-12-08 在 20 实测确认）。
      const hit = pickActions(cell);
      if (hit.length) return hit;
      const clone = fixedRightRows[idx];
      if (!clone) return hit;
      const ctds = clone.querySelectorAll('td');
      return pickActions(ctds[ctds.length - 1]);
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
    //
    // ⚠️ 节点页资源占用指示条（工具栏「指标」项）两侧 DOM 不同：
    //    原版 = div.node-list-indicators.el-button（被 .el-button 命中）文本
    //           `CPU21.4% 内存60.5% 容器组67.9%`；
    //    复刻 = div.node-capacity-strip（非 button/el-button，旧选择器漏采）文本
    //           `CPU1.9% 内存9.4% 容器组29.4% 全集群口径`。
    //    数值是实时指标（采样时刻 + 计算范围不同，复刻还是全集群口径）⇒ 只比
    //    「指标标签序」语义：统一归一为 `指标:CPU|内存|容器组`，不比百分比/口径文案。
    const normToolbarText = (s) => {
      if (/CPU/.test(s) && /内存/.test(s) && /容器组/.test(s)) {
        return '指标:CPU|内存|容器组';
      }
      return s;
    };
    const toolbar = [
      ...document.querySelectorAll(
        'button, a.el-button, .el-button, .node-capacity-strip, .node-list-indicators',
      ),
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
      .filter(Boolean)
      .map(normToolbarText);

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
  routes: [],
  pages: {},
};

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
    routes = await runtimeRoutes();
    console.error('[' + SIDE + '] 运行时路由 ' + routes.length + ' 条');
  }

  let paths = PATHS_ARG
    ? PATHS_ARG.split(',')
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
      const scope = [];
      if (CLUSTER_ID) scope.push('clusterId=' + encodeURIComponent(CLUSTER_ID));
      if (NAMESPACE) scope.push('namespace=' + encodeURIComponent(NAMESPACE));
      const target = scope.length
        ? p + (p.includes('?') ? '&' : '?') + scope.join('&')
        : p;
      await nav(target);
      const rowWait = await waitForRows();
      const snap = await settled();
      snap.rowWait = rowWait;
      snap.errors = consoleErrors.slice(0, 3);
      result.pages[p] = snap;
    } catch (e) {
      result.pages[p] = { error: String(e).slice(0, 200) };
    }
    // 逐页落盘：全量跑会被后台任务超时杀掉，只在结尾写一次 ⇒ 一个文件都不剩（已踩过）。
    // 每 10 页写一次，代价可忽略，被杀后还能拿到大部分结果。
    if (OUT && i % 10 === 0) {
      writeFileSync(OUT, JSON.stringify(result, null, 1));
    }
    if (i % 20 === 0) console.error('[' + SIDE + '] ' + i + '/' + paths.length);
  }
  if (OUT) {
    writeFileSync(OUT, JSON.stringify(result, null, 1));
    console.error('[' + SIDE + '] 已写出 ' + OUT);
  }
} catch (e) {
  console.error('[' + SIDE + '] 失败：' + String(e).slice(0, 300));
  process.exitCode = 1;
} finally {
  await browser.close();
}
