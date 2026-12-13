#!/usr/bin/env node
/**
 * KuBuddy —— 原版 ↔ 复刻「交互级」A/B 对拍器。
 *
 * 与 kb_ab_capture.mjs 的分工：
 *   · kb_ab_capture.mjs  = 静态语义指纹（列 / 单元格 / 行内动作 / 分页 / 工具条 / 标签）
 *   · kb_ia_capture.mjs  = **交互行为**指纹（点开什么 / 弹窗长什么样 / 发了什么请求 / 结果态如何）
 *
 * 每个 (页面, 动作) 采集一份「交互指纹」，两侧逐项比对：
 *   · 弹窗：标题 / 字段标签序列 / 按钮文案序列 / 是否可见
 *   · 抽屉：列勾选项文案序列
 *   · 筛选区：展开后的控件标签序列
 *   · 网络：动作期间发出的请求（方法 + 路径 + 关键查询参数）
 *   · 结果态：URL / 行数 / 分页文案 / toast 文案
 *
 * 用法:
 *   node tools/kb_ia_capture.mjs --base http://127.0.0.1:19082 --side orig \
 *     --user admin --pass 'xxx' --out /tmp/ia-orig.json --paths /k8s/api/pods
 *   node tools/kb_ia_capture.mjs --base http://127.0.0.1:5174 --side mine \
 *     --user admin --pass 'xxx' --out /tmp/ia-mine.json --paths /k8s/api/pods
 *   node tools/kb_ia_diff.mjs --orig /tmp/ia-orig.json --mine /tmp/ia-mine.json --md /tmp/ia.md
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 1 ? process.argv[i + 1] : def;
}

const BASE = (arg('base', 'http://127.0.0.1:19082') || '').replace(/\/$/, '');
const SIDE = arg('side', 'mine');
const USER = arg('user', 'admin');
const PASS = arg('pass', process.env.KB_PASS || '');
const OUT = arg('out', '/tmp/ia.json');
const PATHS = (arg('paths', '') || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const CLUSTER_ID = arg('cluster-id', '');
const EXE = arg(
  'exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
);
const VIEWPORT_W = Number(arg('width', '1440'));
const VIEWPORT_H = Number(arg('height', '900'));

const SETTLE = Number(arg('settle', '2500'));
/** 采集前把范围拨成「全命名空间」，两侧同范围才可比。 */
const SCOPE_ALL = !process.argv.includes('--no-scope-all');

/** 采集到的请求白名单前缀：只关心交互动作触发的业务请求。 */
const REQ_RE = /\/api\/|\/k8s-api\/|\/k8s-proxy\//;
/** dev server 的源码模块请求（?import / /src/）不是业务请求 ⇒ 生产环境不存在，排除。 */
const REQ_DEV_RE = /\/src\/|\?import|&import/;

/** 归一：品牌名、动态 id、时间戳。 */
const norm = (s) =>
  String(s || '')
    .replace(/ku-?buddy/gi, 'BRAND')
    .replace(/kuboard/gi, 'BRAND')
    .replace(/[0-9a-f]{12,}/gi, '<id>')
    .replace(
      /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g,
      '<ts>',
    )
    .replace(/\d+\s*(秒|分钟|小时|天|个月|年前|前|后)/g, '<rel>')
    .replace(/\s+/g, ' ')
    .trim();

/** 读一组元素的可见文本序列（去重、保序）。 */
const textsOf = (locator, limit = 60) =>
  locator.evaluateAll(
    (els, lim) =>
      els
        .filter((e) => {
          const st = getComputedStyle(e);
          if (st.display === 'none' || st.visibility === 'hidden') return false;
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .map((e) =>
          (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(),
        )
        .filter(Boolean)
        .slice(0, lim),
    limit,
  );

/** 采集当前页面的「可见对话框 / 抽屉」结构。 */
async function dialogs(page) {
  const sel = '.el-dialog, .el-drawer, .el-message-box';
  const nodes = page.locator(sel);
  const n = await nodes.count();
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = nodes.nth(i);
    const visible = await d.isVisible().catch(() => false);
    if (!visible) continue;
    const title = await d
      .locator('.el-dialog__title, .el-drawer__title, .el-message-box__title')
      .first()
      .innerText()
      .catch(() => '');
    const fields = await textsOf(d.locator('.el-form-item__label, label'), 40);
    const buttons = await textsOf(
      d.locator(
        '.el-dialog__footer button, .el-drawer__footer button, .el-message-box__btns button',
      ),
      20,
    );
    const bodyText = await textsOf(
      d.locator('.el-dialog__body, .el-drawer__body'),
      40,
    );
    out.push({
      title: norm(title),
      fields: fields.map(norm),
      buttons: buttons.map(norm),
      body: bodyText.map(norm),
    });
  }
  return out;
}

/** 采集筛选区（表格上方的表单区）控件标签。 */
async function filterControls(page) {
  const bar = page
    .locator(
      '.el-form, form, .vben-pro-table, .vxe-table--form, [class*="search"], [class*="filter"]',
    )
    .first();
  if ((await bar.count()) === 0) return [];
  const labels = await textsOf(
    bar.locator(
      '.el-form-item__label, label, .vben-form-item__label, [class*="label"]',
    ),
    40,
  );
  return [...new Set(labels.map(norm).filter((t) => t && t.length <= 24))];
}

/** 采集表格工具条按钮（排除分页器与单元格内的操作）。 */
async function toolbarButtons(page) {
  const t = page.locator(
    '.el-table__toolbar, .vxe-table--toolbar, [class*="toolbar"], [class*="header-extra"]',
  );
  const out = [];
  const n = await t.count();
  for (let i = 0; i < n; i++) {
    const btns = await textsOf(t.nth(i).locator('button, .el-button'), 30);
    out.push(...btns);
  }
  return [...new Set(out.map(norm).filter((t) => t && t.length <= 24))];
}

/** 采集列设置抽屉里的勾选项（列名）。 */
async function columnPicker(page) {
  const c = page.locator('.el-checkbox, [class*="column"] .el-checkbox');
  const n = await c.count();
  if (n === 0) return [];
  const labels = await textsOf(c, 60);
  return [...new Set(labels.map(norm).filter(Boolean))];
}

/** 采集表格首行表头。 */
async function headers(page) {
  const th = page.locator(
    '.el-table__header th, .vxe-header--column, thead th',
  );
  const out = [];
  const n = await th.count();
  for (let i = 0; i < n; i++) {
    // ⚠️ 必须过滤不可见：复刻的页面 DOM 里同时挂着**隐藏的分组视图表**，
    // 不过滤会把它的列名（已缓存对象 / 最近同步）算成平铺列表的表头
    // ⇒ 误报「原版已缓存对象数 / 最近更新 vs 复刻已缓存对象 / 最近同步」。
    const visible = await th
      .nth(i)
      .evaluate((e) => {
        const st = getComputedStyle(e);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .catch(() => false);
    if (!visible) continue;
    const t = await th
      .nth(i)
      .innerText()
      .catch(() => '');
    const t2 = norm(t);
    if (t2) out.push(t2);
  }
  return [...new Set(out)];
}

/** 采集分页器文案。 */
async function pager(page) {
  const p = page.locator('.el-pagination, .vxe-pager, [class*="pagination"]');
  if ((await p.count()) === 0) return null;
  return norm(
    await p
      .first()
      .innerText()
      .catch(() => ''),
  );
}

/** 采集 toast / 消息提示。 */
async function toasts(page) {
  const t = page.locator(
    '.el-message, .el-notification, [class*="toast"], [class*="message"]',
  );
  const raw = (await textsOf(t, 10)).map(norm);
  // 剔除「检测到新版本」这类版本态浮层（两侧版本号不同 ⇒ 假阳性）与纯数字（多为误命中的计数）
  return raw.filter(
    (x) =>
      x &&
      !/检测到新版本|当前最新的版本|忽略此版本/.test(x) &&
      !/^\d+$/.test(x),
  );
}

/** 行数（数据行，排除固定列克隆）。 */
async function rowCount(page) {
  const rows = page.locator(
    '.el-table__body-wrapper tbody tr.el-table__row, .vxe-body--row',
  );
  const n = await rows.count();
  if (n > 0) {
    // vxe / el-table fixed 列会渲染克隆表 ⇒ 用去重后的行数
    return await rows.evaluateAll((els) => {
      const seen = new Set();
      for (const e of els) {
        const key =
          (e.getAttribute('rowid') || '') +
          '|' +
          (e.innerText || '').slice(0, 80);
        seen.add(key);
      }
      return seen.size;
    });
  }
  return 0;
}

/** 页面级基础指纹。 */
async function baseFingerprint(page) {
  return {
    url: norm(page.url()),
    headers: await headers(page),
    toolbar: await toolbarButtons(page),
    filter: await filterControls(page),
    pager: await pager(page),
    pageButtons: (await pageButtons(page)).map(norm),
    rows: await rowCount(page),
    empty: (
      await textsOf(
        page.locator('.el-table__empty-text, .vxe-empty, [class*="empty"]'),
        3,
      )
    ).map(norm),
  };
}

/** 内容区根节点（排除 vben 外壳顶栏：收起菜单 / 全局搜索 / 主题 / 语言 / 消息通知）。 */
const CONTENT_SEL = [
  '.vben-layout-content',
  '[class*="layout-content"]',
  '[class*="main-content"]',
  '.el-main',
  '.app-main',
  'main',
];

async function contentRoot(page) {
  for (const sel of CONTENT_SEL) {
    const n = await page.locator(sel).count();
    if (n > 0) {
      const visible = await page
        .locator(sel)
        .first()
        .isVisible()
        .catch(() => false);
      if (visible) return sel;
    }
  }
  return null;
}

/** 在内容区里按文本匹配并点击一个可点元素（跨 Element UI / Element Plus 通用）。 */
async function clickByText(page, re, { scope = 'content' } = {}) {
  const root = scope === 'content' ? await contentRoot(page) : null;
  const handle = await page.evaluateHandle(
    ({ reSrc, rootSel }) => {
      const re = new RegExp(reSrc);
      const scope = rootSel ? document.querySelector(rootSel) : document;
      if (!scope) return null;
      const visible = (e) => {
        const st = getComputedStyle(e);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const candidates = [
        ...scope.querySelectorAll(
          'button, .el-button, a, [role="button"], span, div',
        ),
      ].filter((e) => {
        if (!visible(e)) return false;
        // 只取「叶子」节点，避免命中整块容器
        if (
          e.children.length &&
          ![...e.children].some((c) => c.tagName === 'BUTTON')
        )
          return false;
        const t = (e.innerText || e.textContent || '')
          .replace(/\s+/g, ' ')
          .trim();
        return t && t.length <= 20 && re.test(t);
      });
      const el = candidates[0];
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      el.click();
      return el.innerText
        ? el.innerText.replace(/\s+/g, ' ').trim().slice(0, 20)
        : 'clicked';
    },
    { reSrc: re.source, rootSel: root },
  );
  const value = await handle.jsonValue().catch(() => null);
  return value;
}

/** 页面级「动作面」清单：所有可见、且不在表格主体/分页器/弹窗里的按钮。 */
async function pageButtons(page) {
  const root = await contentRoot(page);
  return await page.evaluate((rootSel) => {
    const visible = (e) => {
      const st = getComputedStyle(e);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const skip =
      '.el-table__body-wrapper, .vxe-body--row, tbody, .el-pagination, .vxe-pager, ' +
      '.el-dialog, .el-drawer, .el-message-box, .el-message, .el-notification';
    const scope = rootSel ? document.querySelector(rootSel) : document;
    if (!scope) return [];
    const out = [];
    for (const b of scope.querySelectorAll(
      'button, .el-button, [role="button"]',
    )) {
      if (!visible(b)) continue;
      if (b.closest(skip)) continue;
      const t = (b.innerText || b.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      const aria = (
        b.getAttribute('aria-label') ||
        b.getAttribute('title') ||
        ''
      ).trim();
      const label = (t || aria).slice(0, 30);
      if (!label) continue;
      out.push(label);
    }
    return [...new Set(out)];
  }, root);
}

/** 候选「入口型」按钮（点开会打开弹窗/抽屉的那些）。 */
const ENTRY_RE =
  /设置|列|配置|筛选|搜索|刷新|导出|导入|新增|新建|添加|批量|删除|编辑|查看|详情|日志|终端|更多|重新|重启|伸缩|扩缩|回滚|升级|修改|复制|迁移|诊断|工具|锁定|展开/;

const ACTIONS = [
  {
    id: 'entry-buttons',
    label: '逐个点击入口型按钮，记录各自动���打开的弹窗',
    async run(page) {
      const found = [];
      const max = 12;
      for (let i = 0; i < max; i++) {
        const root = await contentRoot(page);
        const candidates = await page.evaluate(
          ({ reSrc, rootSel }) => {
            const re = new RegExp(reSrc);
            const visible = (e) => {
              const st = getComputedStyle(e);
              if (st.display === 'none' || st.visibility === 'hidden')
                return false;
              const r = e.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            };
            const skip =
              '.el-table__body-wrapper, .vxe-body--row, tbody, .el-pagination, .vxe-pager, ' +
              '.el-dialog, .el-drawer, .el-message-box, .el-message, .el-notification';
            const list = [];
            const scope = rootSel ? document.querySelector(rootSel) : document;
            if (!scope) return list;
            for (const b of scope.querySelectorAll(
              'button, .el-button, [role="button"]',
            )) {
              if (!visible(b)) continue;
              if (b.closest(skip)) continue;
              const t = (b.innerText || b.textContent || '')
                .replace(/\s+/g, ' ')
                .trim();
              const aria = (
                b.getAttribute('aria-label') ||
                b.getAttribute('title') ||
                ''
              ).trim();
              const label = (t || aria).trim();
              if (!label || !re.test(label)) continue;
              list.push(label.slice(0, 30));
            }
            return list;
          },
          { reSrc: ENTRY_RE.source, rootSel: root },
        );
        if (i >= candidates.length) break;
        const fresh = candidates[i];
        const btn = page
          .locator(
            (root ? root + ' ' : '') +
              'button, ' +
              (root ? root + ' ' : '') +
              '.el-button, ' +
              (root ? root + ' ' : '') +
              '[role="button"]',
          )
          .filter({ hasText: fresh })
          .first();
        if ((await btn.count()) === 0) break;
        await btn.click({ timeout: 6000 }).catch(() => {});
        await page.waitForTimeout(1400);
        const dlg = await dialogs(page);
        const cols = await columnPicker(page);
        found.push({ button: fresh, dialogs: dlg, columns: cols });
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(700);
      }
      return { after: { entries: found } };
    },
  },
  {
    id: 'filter-expand',
    label: '展开筛选区',
    async run(page) {
      const hit = await clickByText(page, /^展开$/);
      if (!hit) return { skipped: '无「展开」按钮' };
      await page.waitForTimeout(1400);
      return { after: { filter: await filterControls(page) } };
    },
  },
  {
    id: 'column-settings',
    label: '列设置',
    async run(page) {
      // 表格右上角的列设置入口（Element UI 是无文字的图标按钮 ⇒ 按图标类名兜底）
      const hit = await clickByText(page, /列设置|列/);
      if (hit) {
        await page.waitForTimeout(1300);
        const dlg = await dialogs(page);
        const cols = await columnPicker(page);
        if (dlg.length || cols.length)
          return { after: { dialogs: dlg, columns: cols } };
      }
      return { skipped: '未找到列设置入口' };
    },
  },
  {
    id: 'row-action-first',
    label: '行内第一个操作',
    async run(page, ctx) {
      // 行内动作：原版不只用 .el-button（还有 a / .el-link / span）⇒ 选择器放宽，
      // 否则「原版无行内操作按钮」会把「原版那页没数据」误报成差异。
      const btn = page
        .locator(
          '.el-table__body-wrapper tbody tr.el-table__row .el-button, ' +
            '.el-table__body-wrapper tbody tr.el-table__row a, ' +
            '.el-table__body-wrapper tbody tr.el-table__row .el-link, ' +
            '.vxe-body--row .el-button, .vxe-body--row a, .vxe-body--row .el-link',
        )
        .first();
      if ((await btn.count()) === 0) return { skipped: '无行内操作按钮' };
      const label = norm(await btn.innerText().catch(() => ''));
      await btn.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1500);
      return { after: { clicked: label, dialogs: await dialogs(page) } };
    },
  },
  {
    id: 'toolbar-first',
    label: '工具条第一个按钮',
    async run(page, ctx) {
      const btn = page
        .locator('.el-table__toolbar button, [class*="toolbar"] button')
        .first();
      if ((await btn.count()) === 0) return { skipped: '无工具条按钮' };
      const label = norm(await btn.innerText().catch(() => ''));
      await btn.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1500);
      return { after: { clicked: label, dialogs: await dialogs(page) } };
    },
  },
  {
    id: 'sort-first-header',
    label: '点击第一个可排序表头',
    async run(page, ctx) {
      const th = page
        .locator(
          '.el-table__header th .sort-caret.ascending, ' +
            '.vxe-header--column.sortable, ' +
            '.el-table__header th .caret-wrapper, ' +
            '.vxe-header--column .vxe-sort-icon, ' +
            '.vxe-header--column .caret-wrapper, ' +
            '.vxe-header--column .sort-caret',
        )
        .first();
      if ((await th.count()) === 0) return { skipped: '无可排序表头' };
      const before = await headers(page);
      await th.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1500);
      return {
        after: { headersBefore: before, headersAfter: await headers(page) },
      };
    },
  },
  {
    id: 'pager-size',
    label: '切每页条数',
    async run(page, ctx) {
      const sel = page
        .locator('.el-pagination .el-select, [class*="pagination"] .el-select')
        .first();
      if ((await sel.count()) === 0) return { skipped: '无分页条数选择器' };
      await sel.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(800);
      const opts = (
        await textsOf(
          page.locator('.el-select-dropdown:visible .el-select-dropdown__item'),
          20,
        )
      ).map(norm);
      return { after: { options: opts } };
    },
  },
];

/** 把范围卡里未勾选的命名空间全部勾上（两侧拨到同一范围）。 */
async function alignScope(page) {
  try {
    const added = await page.evaluate(() => {
      const boxes = [
        ...document.querySelectorAll('input[type="checkbox"]:not(:checked)'),
      ].filter((b) => {
        const r = b.getBoundingClientRect();
        const st = getComputedStyle(b);
        return (
          st.display !== 'none' &&
          st.visibility !== 'hidden' &&
          r.width > 0 &&
          r.height > 0
        );
      });
      // 只点「范围卡」里的（左侧栏前 60 个可见勾选框），避免误点表格多选列
      for (const b of boxes.slice(0, 60)) {
        b.click();
      }
      return boxes.slice(0, 60).length;
    });
    if (added > 0) {
      await page.waitForTimeout(2500);
    }
  } catch {
    /* 范围卡不存在（表单页）⇒ 忽略 */
  }
}

async function main() {
  let browser = await chromium.launch({
    headless: true,
    executablePath: EXE,
  });
  let page = await browser.newPage({
    viewport: { width: VIEWPORT_W, height: VIEWPORT_H },
    locale: 'zh-CN',
  });

  const requests = [];
  const attachRequestLogger = (pg) => {
    pg.on('request', (req) => {
      const u = req.url();
      if (!REQ_RE.test(u)) return;
      if (REQ_DEV_RE.test(u)) return;
      requests.push(
        norm(req.method() + ' ' + u.replace(/^https?:\/\/[^/]+/, '')),
      );
    });
  };
  attachRequestLogger(page);

  // 登录（会话崩了要能重建 ⇒ 抽成函数）
  const login = async () => {
    await page
      .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
      .catch(() => {});
    await page
      .locator('input[type="password"]')
      .first()
      .waitFor({ state: 'visible', timeout: 180000 });
    await page.waitForTimeout(1200);
    await page
      .locator('input[type="text"], input:not([type])')
      .first()
      .fill(USER);
    await page.locator('input[type="password"]').first().fill(PASS);
    await page
      .locator(
        'button[type="submit"], button:has-text("登录"), button:has-text("登 录")',
      )
      .first()
      .click();
    await page
      .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
      .catch(() => {});
    await page.waitForTimeout(1500);
  };

  /**
   * 重建浏览器会话（长跑时页面偶发崩溃：'Target page, context or browser has been closed'）。
   * ⇒ 崩了就换一条会话重来当前页，而不是整轮采集中断。
   */
  const reopenSession = async () => {
    try {
      await browser.close();
    } catch {
      /* ignore */
    }
    browser = await chromium.launch({ headless: true, executablePath: EXE });
    page = await browser.newPage({
      viewport: { width: VIEWPORT_W, height: VIEWPORT_H },
      locale: 'zh-CN',
    });
    attachRequestLogger(page);
    await login();
  };

  // 登录
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
    .catch(() => {});
  await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 180000 });
  await page.waitForTimeout(1200);
  await page
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill(USER);
  await page.locator('input[type="password"]').first().fill(PASS);
  await page
    .locator(
      'button[type="submit"], button:has-text("登录"), button:has-text("登 录")',
    )
    .first()
    .click();
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
    .catch(() => {});
  await page.waitForTimeout(1500);

  const result = {
    side: SIDE,
    base: BASE,
    generatedAt: new Date().toISOString(),
    pages: [],
  };

  for (const p of PATHS) {
    const target = CLUSTER_ID
      ? p + '?clusterId=' + encodeURIComponent(CLUSTER_ID)
      : p;
    let pageEntry = null;
    // 崩了 ⇒ 重建会话重试本页（最多 2 次），仍失败则记一条占位并继续下一页
    for (let attempt = 0; attempt < 3 && !pageEntry; attempt++) {
      try {
        requests.length = 0;
        await page
          .goto(BASE + target, {
            waitUntil: 'domcontentloaded',
            timeout: 120000,
          })
          .catch(() => {});
        // 范围对齐：原版资源列表默认**不勾任何命名空间**（请求 clusterIdNamespaces=<cid> ⇒ 0 行），
        // 复刻默认全选（<cid>/* ⇒ 全量）。两侧范围不同 ⇒ 数据层不可比（全是假差异）。
        // ⇒ 采集时把两侧拨到同一范围：勾上范围内所有未勾的命名空间。
        if (SCOPE_ALL) {
          await alignScope(page);
        }
        // ⚠️ 固定 settle 会把「表格/分页器还没渲染完」的页采成空态
        // （实测：20 环境 3.5s settle 时 pods 页分页器尚未出现 ⇒ 误报「无分页条数选择器」）。
        // ⇒ 先等「页面主体就位」的信号，再等 settle。
        await page
          .waitForSelector(
            '.el-table, .vxe-table, .el-pagination, .vxe-pager, .kb-list, .kb-empty, [class*="pagination"]',
            { timeout: 20000, state: 'attached' },
          )
          .catch(() => {});
        await page.waitForTimeout(SETTLE);
        const base = await baseFingerprint(page);
        pageEntry = { path: p, base, actions: [] };
        for (const act of ACTIONS) {
          requests.length = 0;
          let res;
          try {
            res = await act.run(page, {});
          } catch (e) {
            res = { error: String(e?.message ?? e).slice(0, 200) };
          }
          let toast = [];
          try {
            toast = await toasts(page);
          } catch {
            toast = [];
          }
          pageEntry.actions.push({
            id: act.id,
            label: act.label,
            ...res,
            requests: [...new Set(requests)].slice(0, 12),
            toast,
          });
          // 关掉可能打开的弹窗/抽屉，避免串味
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(600);
        }
      } catch (e) {
        console.error(
          '[ia] ' +
            SIDE +
            ' ' +
            p +
            ' 第 ' +
            (attempt + 1) +
            ' 次异常：' +
            String(e?.message ?? e).slice(0, 120),
        );
        pageEntry = null;
        try {
          await reopenSession();
        } catch (e2) {
          console.error(
            '[ia] 会话重建失败：' + String(e2?.message ?? e2).slice(0, 120),
          );
        }
      }
    }
    if (!pageEntry) {
      pageEntry = {
        path: p,
        base: {
          url: '',
          headers: [],
          toolbar: [],
          filter: [],
          pager: null,
          rows: 0,
          empty: [],
        },
        actions: [],
        error: '采集失败（浏览器崩溃，已重试 3 次）',
      };
    }
    result.pages.push(pageEntry);
    // 每页落盘 ⇒ 中途崩溃也不丢前面的页
    writeFileSync(OUT, JSON.stringify(result, null, 2));
    console.error('[ia] ' + SIDE + ' ' + p + ' done');
  }

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(OUT);
  await browser.close();
}

main().catch((e) => {
  console.error(String(e?.stack ?? e));
  process.exit(1);
});
