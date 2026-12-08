#!/usr/bin/env node
/**
 * KuBuddy —— 逐页逐按钮「真实点击」探针（43 环境 A/B 用）。
 *
 * 与 kb_ab_capture.mjs 的分工：
 *   · 那个只取静态指纹（表头/单元格/工具栏标签），**不点击**；
 *   · 这个真的点每个控件，记录「点了之后发生了什么」：
 *     弹窗/抽屉（标题+字段+按钮）、路由跳转、toast、控制台错误、4xx/5xx。
 *
 * 用法：
 *   node tools/kb_click_probe.mjs --base http://10.60.226.43:30893 --side mine \
 *     --out /tmp/mine-click.json --shots /tmp/shots-mine [--paths a,b] [--routes-only]
 *
 * 安全：默认**不点**破坏性控件（删除/注销/移除/重置），只登记为 skipped。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const BASE = (arg('base', 'http://10.60.226.43:30893') || '').replace(
  /\/$/,
  '',
);
const SIDE = arg('side', 'mine');
const USER = arg('user', 'admin');
const PASS = arg('pass', process.env.KB_PASS || '');
const OUT = arg('out', '/tmp/click.json');
const SHOTS = arg('shots', '/tmp/shots');
const PATHS_ARG = arg('paths', '');
const EXE = arg('exe', '');
const CLUSTER_ID = arg('cluster-id', '');
const ROUTES_ONLY = process.argv.includes('--routes-only');
/** 只枚举控件清单、不点击（跑得快，用于两侧控件面全量比对）。 */
const LIST_ONLY = process.argv.includes('--list-only');
const MAX_BUTTONS = Number(arg('max-buttons', '24'));
const SETTLE = Number(arg('settle', '900'));
const NO_SHOTS = process.argv.includes('--no-shots');

mkdirSync(SHOTS, { recursive: true });
mkdirSync(dirname(OUT), { recursive: true });

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
  extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
});
const page = await ctx.newPage();
// 导入类按钮会唤起原生文件选择器：headless 下直接取消，避免挂住。
page.on('filechooser', (fc) => fc.setFiles([]).catch(() => {}));
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();

let consoleErrors = [];
let netFails = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(norm(m.text()).slice(0, 180));
});
page.on('pageerror', (e) =>
  consoleErrors.push('pageerror: ' + norm(String(e)).slice(0, 180)),
);
page.on('response', (r) => {
  const u = r.url();
  if (r.status() >= 400 && !/\.(png|jpg|svg|ico|woff2?)(\?|$)/.test(u)) {
    netFails.push(r.status() + ' ' + u.replace(BASE, '').slice(0, 160));
  }
});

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
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page
    .evaluate(() => {
      try {
        localStorage.setItem('kuboard-global.language', 'zh');
      } catch {}
    })
    .catch(() => {});
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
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
  if (/\/login/.test(page.url())) throw new Error('登录失败，仍停在 /login');
}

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
        if (!p || p.includes(':') || p.includes('*')) continue;
        if (/^\/(login|redirect)/.test(p)) continue;
        set.add(p);
      }
    }
    return [...set].sort();
  });
}

async function nav(path) {
  // ⚠️ 必须硬导航：实测复刻侧 router.push 到 /auth/groups 时 tab 与 URL 都变了，
  //    但 router-view 正文保持空白（20 个控件消失）⇒ 软导航采集会把整页误判成空页。
  //    菜单点击（用户真实路径）渲染正常，故这是探针口径问题，不是产品缺陷。
  const target =
    path +
    (CLUSTER_ID
      ? (path.includes('?') ? '&' : '?') + 'clusterId=' + CLUSTER_ID
      : '');
  await page
    .goto(BASE + target, { waitUntil: 'domcontentloaded' })
    .catch(() => {});
  await page
    .waitForFunction(() => (document.body.innerText || '').length > 120, {
      timeout: 10000,
    })
    .catch(() => {});
  await page.waitForTimeout(Number(arg('navwait', '1200')));
}

/** 枚举可点控件（排除导航骨架、分页器、弹层内）。 */
async function collectClickables() {
  return await page.evaluate(() => {
    const EXCLUDE_SEL = [
      'header',
      'aside',
      '.vben-menu',
      '.el-menu',
      '.el-menu--horizontal',
      'nav',
      '.el-pagination',
      '.vxe-pager',
      '[class*="pagination"]',
      '.el-dialog',
      '.el-drawer',
      '.el-message-box',
      '.el-overlay',
      '[role="dialog"]',
      '.el-breadcrumb',
      '.app-logo',
      'footer',
    ].join(',');
    // 有副作用的控件一律只登记不点击：43 是共享测试集群，误点「驱逐/重启/卸载」会真的改集群状态。
    const DESTRUCTIVE =
      /删除|移除|注销|重置密码|驱逐|封锁|解封|重启|停止|终止|卸载|回滚|恢复|升级|清空|轮转|更新证书|Reset|Delete|Remove|Drain|Cordon|Reboot|Stop|Uninstall|Restore|Upgrade/;
    const seen = new Map();
    const out = [];
    const cands = [
      ...document.querySelectorAll(
        'button, a, [role="button"], .el-tabs__item, .vxe-table--expand-btn, .el-table__expand-icon, span.link',
      ),
    ];
    for (const el of cands) {
      if (el.closest(EXCLUDE_SEL)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const st = getComputedStyle(el);
      if (
        st.visibility === 'hidden' ||
        st.display === 'none' ||
        Number(st.opacity) === 0
      )
        continue;
      let label = (
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.innerText ||
        el.textContent ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
      const testid = el.getAttribute('data-testid') || '';
      if (!label) {
        const svg = el.querySelector('svg');
        const d = svg
          ? (
              svg.querySelector('path')?.getAttribute('d') ||
              svg.innerHTML ||
              ''
            )
              .replace(/\s+/g, '')
              .slice(0, 40)
          : '';
        label = d ? 'icon:' + d : testid || '';
      }
      if (!label) continue;
      const inRow = !!el.closest('tbody, tr, .vxe-body--row');
      // ⚠️ E4（2026-12-09）：去重键必须带**上下文**（行内 row vs 工具栏 bar）。
      //   只按 label+className 去重时，行内「删除」会与工具栏同名同类的「删除」撞键被吃掉，
      //   表现为「原版行内删除在控件面消失」的假差。行内同类动作仍按行去重（只登记一次），
      //   并用 rowsWith 记录有多少行带该动作。
      const key =
        label +
        '|' +
        (el.className || '').toString().slice(0, 40) +
        '|' +
        (inRow ? 'row' : 'bar');
      const hit = seen.get(key);
      if (hit) {
        hit.rowsWith += 1;
        continue;
      }
      const disabled =
        el.disabled === true ||
        el.getAttribute('aria-disabled') === 'true' ||
        el.classList.contains('is-disabled');
      const entry = {
        label,
        testid,
        key,
        disabled,
        inRow,
        destructive: DESTRUCTIVE.test(label),
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || '').slice(0, 60),
        idx: out.length,
        rowsWith: 1,
      };
      seen.set(key, entry);
      out.push(entry);
    }
    return out;
  });
}

/** 按 key 重定位并点击（DOM 重排后 index 会失效）。 */
async function clickKey(wantKey) {
  return await page.evaluate((want) => {
    const EXCLUDE_SEL = [
      'header',
      'aside',
      '.vben-menu',
      '.el-menu',
      '.el-menu--horizontal',
      'nav',
      '.el-pagination',
      '.vxe-pager',
      '[class*="pagination"]',
      '.el-dialog',
      '.el-drawer',
      '.el-message-box',
      '.el-overlay',
      '[role="dialog"]',
      '.el-breadcrumb',
      '.app-logo',
      'footer',
    ].join(',');
    const seen = new Set();
    const list = [];
    // 与 enumerate 同口径：key = label|class|上下文（见 E4）。
    for (const el of document.querySelectorAll(
      'button, a, [role="button"], .el-tabs__item, .vxe-table--expand-btn, .el-table__expand-icon, span.link',
    )) {
      if (el.closest(EXCLUDE_SEL)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const st = getComputedStyle(el);
      if (
        st.visibility === 'hidden' ||
        st.display === 'none' ||
        Number(st.opacity) === 0
      )
        continue;
      let label = (
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.innerText ||
        el.textContent ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
      const testid = el.getAttribute('data-testid') || '';
      if (!label) {
        const svg = el.querySelector('svg');
        const d = svg
          ? (
              svg.querySelector('path')?.getAttribute('d') ||
              svg.innerHTML ||
              ''
            )
              .replace(/\s+/g, '')
              .slice(0, 40)
          : '';
        label = d ? 'icon:' + d : testid || '';
      }
      if (!label) continue;
      const inRow = !!el.closest('tbody, tr, .vxe-body--row');
      const key =
        label +
        '|' +
        (el.className || '').toString().slice(0, 40) +
        '|' +
        (inRow ? 'row' : 'bar');
      if (seen.has(key)) continue;
      seen.add(key);
      if (key === want) {
        el.scrollIntoView({ block: 'center' });
        el.click();
        return true;
      }
    }
    return false;
  }, wantKey);
}

/** 点击后观察状态。 */
async function observe() {
  return await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return (
        r.width > 2 &&
        r.height > 2 &&
        st.visibility !== 'hidden' &&
        st.display !== 'none'
      );
    };
    const txt = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const dialogs = [
      ...document.querySelectorAll(
        '.el-dialog, .el-drawer, [role="dialog"], .ant-modal',
      ),
    ]
      .filter(vis)
      .map((d) => ({
        title: txt(
          d.querySelector(
            '.el-dialog__title, .el-drawer__title, .ant-modal-title',
          ) || d,
        ).slice(0, 60),
        body: txt(d).slice(0, 900),
        buttons: [...d.querySelectorAll('button, .el-button')]
          .map(txt)
          .filter(Boolean)
          .slice(0, 12),
      }));
    const toasts = [
      ...document.querySelectorAll(
        '.el-message, .el-notification, .ant-message-notice',
      ),
    ]
      .filter(vis)
      .map(txt)
      .slice(0, 5);
    return {
      url: location.pathname,
      dialogs,
      toasts,
      text: txt(document.body).slice(0, 1200),
    };
  });
}

async function closeOverlays() {
  for (let i = 0; i < 3; i++) {
    const open = await page
      .locator(
        '.el-dialog, .el-drawer, .el-message-box, .el-overlay-dialog, [role="dialog"]',
      )
      .filter({ visible: true })
      .count()
      .catch(() => 0);
    if (!open) break;
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(250);
    const btn = page
      .locator(
        '.el-dialog__headerbtn, .el-drawer__close-btn, .el-message-box__headerbtn, .ant-modal-close',
      )
      .filter({ visible: true })
      .first();
    if (await btn.count().catch(() => 0)) {
      await btn.click({ timeout: 2000 }).catch(() => {});
    }
    await page.waitForTimeout(250);
  }
  // 兜底：还有残留遮罩就点遮罩空白处
  const mask = await page
    .locator('.el-overlay')
    .filter({ visible: true })
    .count()
    .catch(() => 0);
  if (mask) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(200);
  }
}

async function shot(name) {
  if (NO_SHOTS) return null;
  const file =
    SHOTS +
    '/' +
    name.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_').slice(0, 120) +
    '.png';
  await page.screenshot({ path: file, fullPage: false }).catch(() => {});
  return file;
}

await login();
let routes = await runtimeRoutes();
if (PATHS_ARG)
  routes = PATHS_ARG.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
if (ROUTES_ONLY) {
  console.log(
    JSON.stringify(
      { side: SIDE, base: BASE, count: routes.length, routes },
      null,
      2,
    ),
  );
  await browser.close();
  process.exit(0);
}

const result = {
  side: SIDE,
  base: BASE,
  ts: new Date().toISOString(),
  pages: [],
};

for (const path of routes) {
  const rec = { path, buttons: [], errors: [], netFails: [] };
  consoleErrors = [];
  netFails = [];
  try {
    await nav(path);
    rec.title = norm(await page.title());
    const bodyLen = await page
      .evaluate(
        () =>
          (document.body.innerText || '').replace(/\s+/g, ' ').trim().length,
      )
      .catch(() => 0);
    rec.bodyLen = bodyLen;
    if (bodyLen < 120) rec.blank = true;
    rec.shot = await shot('page' + path);
    const pageErrs = [...consoleErrors];
    const buttons = await collectClickables();
    rec.buttonCount = buttons.length;
    rec.allButtons = buttons.map((b) => ({
      label: b.label,
      inRow: b.inRow,
      tag: b.tag,
      destructive: b.destructive,
      disabled: b.disabled,
    }));
    if (LIST_ONLY) {
      rec.buttons = rec.allButtons;
      result.pages.push(rec);
      continue;
    }
    const picked = buttons.slice(0, MAX_BUTTONS);
    for (const b of picked) {
      const entry = {
        label: b.label,
        testid: b.testid,
        inRow: b.inRow,
        tag: b.tag,
      };
      if (b.destructive) {
        entry.result = 'skipped-destructive';
        rec.buttons.push(entry);
        continue;
      }
      if (b.disabled) {
        entry.result = 'disabled';
        rec.buttons.push(entry);
        continue;
      }
      consoleErrors = [];
      netFails = [];
      const ok = await clickKey(b.key);
      if (!ok) {
        entry.result = 'stale';
        rec.buttons.push(entry);
        continue;
      }
      await page.waitForTimeout(SETTLE);
      const ob = await observe();
      entry.result = ob.dialogs.length
        ? 'overlay'
        : ob.url !== path.split('?')[0]
          ? 'navigate'
          : ob.toasts.length
            ? 'toast'
            : 'noop';
      entry.url = ob.url !== path.split('?')[0] ? ob.url : undefined;
      entry.dialogTitle = ob.dialogs[0]?.title;
      entry.dialogButtons = ob.dialogs[0]?.buttons;
      entry.dialogBody = ob.dialogs[0]?.body?.slice(0, 500);
      entry.toasts = ob.toasts;
      if (ob.dialogs.length || ob.toasts.length)
        entry.shot = await shot(
          'btn' + path + '-' + b.idx + '-' + (b.label || b.testid),
        );
      entry.errors = consoleErrors.slice(0, 4);
      entry.netFails = netFails.slice(0, 4);
      rec.buttons.push(entry);
      await closeOverlays();
      if (ob.url !== path.split('?')[0]) {
        await nav(path);
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
    rec.errors = pageErrs.slice(0, 6);
  } catch (e) {
    rec.fatal = String(e).slice(0, 200);
  }
  result.pages.push(rec);
  console.error(
    '[done] ' +
      path +
      ' buttons=' +
      (rec.buttonCount ?? 0) +
      ' fatal=' +
      (rec.fatal || ''),
  );
}

writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(
  JSON.stringify(
    {
      out: OUT,
      pages: result.pages.length,
      buttons: result.pages.reduce((a, p) => a + (p.buttons?.length || 0), 0),
    },
    null,
    2,
  ),
);
await browser.close();
