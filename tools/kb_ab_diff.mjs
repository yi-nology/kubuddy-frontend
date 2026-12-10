#!/usr/bin/env node
/**
 * KuBuddy —— 原版 ↔ 复刻「逐页语义指纹」比对器。
 *
 * v4 口径（2026-12-07 改）：
 *   · 列：按**表头标签**建索引（而不是按位置）⇒ 复选框空列、数量不同的空列不影响比较；
 *   · 值：按标签逐行比（取前 N 行），品牌归一后逐字比；
 *   · 行内动作：逐个元素比（不是整格 innerText）；
 *   · 分页：比**数值**（总数 / 每页条数 / 档位），不比文案；
 *   · 工具栏按钮 / 页签 / 表单标签 / 空态：按集合比。
 *
 * 修掉的 bug：上一版 `onlyMine = mPaths.filter(p => !mPaths.includes(p))`（把自己当全集）
 * ⇒ 恒为 0，52 条「仅复刻有」的路由被吃掉。
 *
 * 用法: node tools/kb_ab_diff.mjs --orig /tmp/orig.json --mine /tmp/mine.json \
 *         [--md /tmp/report.md] [--json /tmp/report.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const ORIG = arg('orig', '');
const MINE = arg('mine', '');
const MD = arg('md', '');
const JSON_OUT = arg('json', '');

/** 品牌归一：两侧产品名不同，不算差异。 */
function brand(s) {
  return (s || '')
    .replace(/Kuboard|kuBoard|KuBuddy|kubuddy/gi, 'BRAND')
    .replace(/\s+/g, ' ')
    .trim();
}
const uniq = (arr) =>
  [...new Set((arr || []).map(brand).filter(Boolean))].sort();

function diffSet(a, b) {
  const A = new Set(uniq(a));
  const B = new Set(uniq(b));
  return {
    onlyOrig: [...A].filter((x) => !B.has(x)),
    onlyMine: [...B].filter((x) => !A.has(x)),
  };
}

/** 表头标签 ⇒ 列序号（忽略空表头＝复选框列）。 */
function labelIndex(headerRaw) {
  const map = new Map();
  (headerRaw || []).forEach((h, i) => {
    const t = brand(h);
    if (t) map.set(t, i);
  });
  return map;
}

/**
 * 行 ⇒ {表头标签: 值}。
 *
 * 「操作」列特殊处理：单元格 innerText 是几个按钮的**拼接**
 * （原版「日志/终端 YAML 删除」vs 复刻「日志/终端YAML删除」）⇒ 纯文本比必然假差，
 * 改用**逐个动作标签**（rowActions）归一后再比。
 */
function rowByLabel(headerRaw, cells, actions) {
  const out = {};
  (headerRaw || []).forEach((h, i) => {
    const t = brand(h);
    if (!t || Object.hasOwn(out, t)) return;
    out[t] = t === '操作' ? uniq(actions).join('|') : brand((cells || [])[i]);
  });
  return out;
}

/**
 * 排序差异（差异 C2）：按表头标签比 sortBtn / sortIcon / sortLabel。
 *
 * ⚠️ 旧口径只比「表头文本」，两侧排序能力差异（sortBtn / sortIcon）全靠临时 DOM 探针；
 * 这里把它落进可复跑的 diff：原版是 button + aria-label「按 {列名} 排序」，
 * 复刻是 vxe 图标（本轮补了 role=button + 同一个 aria-label）。
 */
function sortDiffByLabel(oHeaderRaw, oSort, mHeaderRaw, mSort) {
  const out = [];
  const oIdx = labelIndex(oHeaderRaw);
  const mIdx = labelIndex(mHeaderRaw);
  for (const [label, i] of oIdx) {
    if (!mIdx.has(label)) continue;
    const a = (oSort || [])[i] || {};
    const b = (mSort || [])[mIdx.get(label)] || {};
    const parts = [];
    if (!!a.sortBtn !== !!b.sortBtn)
      parts.push({ field: 'sortBtn', orig: !!a.sortBtn, mine: !!b.sortBtn });
    if (!!a.sortIcon !== !!b.sortIcon)
      parts.push({ field: 'sortIcon', orig: !!a.sortIcon, mine: !!b.sortIcon });
    if (brand(a.sortLabel || '') !== brand(b.sortLabel || ''))
      parts.push({
        field: 'sortLabel',
        orig: a.sortLabel || '',
        mine: b.sortLabel || '',
      });
    if (parts.length) out.push({ label, parts });
  }
  return out;
}

/** 行展开差异（差异 C1 / E2）：按**数量**比，aria-label 另列。 */
function expandDiff(o, m) {
  const oc = o.expandCount ?? -1;
  const mc = m.expandCount ?? -1;
  return {
    countOrig: oc,
    countMine: mc,
    countDiff: oc !== mc,
    labelDiff: diffSet(o.expandLabels, m.expandLabels),
  };
}

/**
 * 首行单元格可点性差异（差异 E12 / B8）。
 *
 * ⚠️ 判据在采集侧已改为 **a 或 button**（或 role=button）——只查 a 会把原版
 * `button.el-button.is-link.text-mono.kb-object-name` 与 HPA「Reference」误判成不可点。
 */
function cellLinkDiff(o, m) {
  const out = [];
  const oIdx = labelIndex(o.headerRaw);
  const mIdx = labelIndex(m.headerRaw);
  const oRow0 = (o.cellLinks || [])[0] || [];
  const mRow0 = (m.cellLinks || [])[0] || [];
  for (const [label, i] of oIdx) {
    if (!mIdx.has(label)) continue;
    const a = oRow0[i];
    const b = mRow0[mIdx.get(label)];
    if (!a || !b) continue;
    if (!!a.link !== !!b.link)
      out.push({
        label,
        orig: !!a.link,
        mine: !!b.link,
        origText: a.t,
        mineText: b.t,
      });
  }
  return out;
}

const O = JSON.parse(readFileSync(ORIG, 'utf8'));
const M = JSON.parse(readFileSync(MINE, 'utf8'));

const oPaths = Object.keys(O.pages || {});
const mPaths = Object.keys(M.pages || {});
const common = oPaths.filter((p) => mPaths.includes(p));
const onlyOrig = oPaths.filter((p) => !mPaths.includes(p));
const onlyMine = mPaths.filter((p) => !oPaths.includes(p));

const rows = [];
for (const p of common) {
  const o = O.pages[p] || {};
  const m = M.pages[p] || {};
  const oIdx = labelIndex(o.headerRaw);
  const mIdx = labelIndex(m.headerRaw);
  const d = {
    path: p,
    oErr: o.error || '',
    mErr: m.error || '',
    headerDiff: diffSet(o.headers, m.headers),
    rowCountOrig: o.rowCount ?? -1,
    rowCountMine: m.rowCount ?? -1,
    cellDiff: [],
    actionDiff: [],
    sortDiff: sortDiffByLabel(
      o.headerRaw,
      o.headerSort,
      m.headerRaw,
      m.headerSort,
    ),
    expandDiff: expandDiff(o, m),
    cellLinkDiff: cellLinkDiff(o, m),
    // E10 / E11：某一侧等首屏数据行**超时** ⇒ 行数差异不可信，必须复核后再判。
    rowWait: { orig: o.rowWait ?? null, mine: m.rowWait ?? null },
    pagerDiff: null,
    toolbarDiff: diffSet(o.toolbar, m.toolbar),
    tabDiff: diffSet(o.tabs, m.tabs),
    labelDiff: diffSet(o.formLabels, m.formLabels),
    emptyDiff: diffSet(o.emptyState, m.emptyState),
  };

  // 值：按标签逐行比（两侧都有的标签才比）
  const oRows = o.rows || [];
  const mRows = m.rows || [];
  const n = Math.min(oRows.length, mRows.length);
  for (let i = 0; i < n; i++) {
    const oa = rowByLabel(o.headerRaw, oRows[i], o.rowActions?.[i]);
    const mb = rowByLabel(m.headerRaw, mRows[i], m.rowActions?.[i]);
    for (const label of Object.keys(oa)) {
      if (!Object.hasOwn(mb, label)) continue;
      if (oa[label] !== mb[label]) {
        d.cellDiff.push({ row: i, label, orig: oa[label], mine: mb[label] });
      }
    }
  }

  // 行内动作：逐个标签比（两侧都有行才比）
  const oa = o.rowActions || [];
  const ma = m.rowActions || [];
  const an = Math.min(oa.length, ma.length);
  for (let i = 0; i < an; i++) {
    if (uniq(oa[i]).join('|') !== uniq(ma[i]).join('|')) {
      d.actionDiff.push({ row: i, orig: oa[i], mine: ma[i] });
    }
  }

  // 分页：比数值
  const op = o.pager || {};
  const mp = m.pager || {};
  const pagerParts = [];
  if ((op.total ?? -1) !== (mp.total ?? -1))
    pagerParts.push({ field: 'total', orig: op.total, mine: mp.total });
  if ((op.pageSize ?? -1) !== (mp.pageSize ?? -1))
    pagerParts.push({
      field: 'pageSize',
      orig: op.pageSize,
      mine: mp.pageSize,
    });
  if (
    JSON.stringify(op.pageSizeOptions || []) !==
    JSON.stringify(mp.pageSizeOptions || [])
  ) {
    pagerParts.push({
      field: 'pageSizeOptions',
      orig: op.pageSizeOptions,
      mine: mp.pageSizeOptions,
    });
  }
  if (pagerParts.length) d.pagerDiff = pagerParts;
  // 分页器**文案**（两侧都用 el-pagination 的页面可逐字比；用 vxe 分页器的页面会报差，
  // 这正是要抓的「组件/文案不一致」）。
  const oPagerText = brand(o.pagerText || '');
  const mPagerText = brand(m.pagerText || '');
  d.pagerTextDiff =
    oPagerText === mPagerText ? null : { orig: oPagerText, mine: mPagerText };

  d.reasons = [];
  if (d.headerDiff.onlyOrig.length || d.headerDiff.onlyMine.length)
    d.reasons.push('header');
  if (d.sortDiff.length) d.reasons.push('sort');
  if (d.expandDiff.countDiff) d.reasons.push('expand');
  if (d.cellLinkDiff.length) d.reasons.push('cellLink');
  if (d.cellDiff.length) d.reasons.push('cells');
  if (d.actionDiff.length) d.reasons.push('actions');
  if (d.pagerDiff) d.reasons.push('pager');
  if (d.pagerTextDiff) d.reasons.push('pagerText');
  if (d.toolbarDiff.onlyOrig.length || d.toolbarDiff.onlyMine.length)
    d.reasons.push('toolbar');
  if (d.tabDiff.onlyOrig.length || d.tabDiff.onlyMine.length)
    d.reasons.push('tabs');
  if (d.labelDiff.onlyOrig.length || d.labelDiff.onlyMine.length)
    d.reasons.push('labels');
  if (d.emptyDiff.onlyOrig.length || d.emptyDiff.onlyMine.length)
    d.reasons.push('empty');
  if (d.rowCountOrig !== d.rowCountMine) d.reasons.push('rowCount');
  d.diffCount = d.reasons.length;
  rows.push(d);
}

const differing = rows
  .filter((r) => r.diffCount > 0)
  .sort((a, b) => b.diffCount - a.diffCount);
const reasonCount = {};
for (const r of rows)
  for (const x of r.reasons) reasonCount[x] = (reasonCount[x] || 0) + 1;

const report = {
  origSide: O.side,
  mineSide: M.side,
  origBase: O.base,
  mineBase: M.base,
  capturedAt: { orig: O.capturedAt, mine: M.capturedAt },
  totals: {
    origPages: oPaths.length,
    minePages: mPaths.length,
    common: common.length,
    onlyOrig: onlyOrig.length,
    onlyMine: onlyMine.length,
    pagesWithDiff: differing.length,
    pagesIdentical: rows.length - differing.length,
  },
  reasonCount,
  onlyOrig,
  onlyMine,
  differing,
};

if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));

const L = [];
L.push('# 逐页语义对拍报告（原版 Kuboard ↔ 复刻 KuBuddy）');
L.push('');
L.push('| 指标 | 值 |');
L.push('| --- | --- |');
for (const [k, v] of Object.entries(report.totals))
  L.push('| ' + k + ' | ' + v + ' |');
L.push('');
L.push('差异类型分布（按受影响页数）：');
L.push('');
L.push('| 类型 | 页数 |');
L.push('| --- | --- |');
for (const [k, v] of Object.entries(reasonCount).sort((a, b) => b[1] - a[1]))
  L.push('| ' + k + ' | ' + v + ' |');
L.push('');
L.push('| 原版入口 | ' + O.base + ' |');
L.push('| 复刻入口 | ' + M.base + ' |');
L.push('');
L.push('## 有差异的页（按差异类型数排序）');
L.push('');
L.push('| 路由 | 类型 | 列缺/多 | 值差异 | 动作差异行 | 分页 | 行数 |');
L.push('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of differing) {
  L.push(
    '| ' +
      r.path +
      ' | ' +
      r.reasons.join(',') +
      ' | ' +
      r.headerDiff.onlyOrig.length +
      '/' +
      r.headerDiff.onlyMine.length +
      ' | ' +
      r.cellDiff.length +
      ' | ' +
      r.actionDiff.length +
      ' | ' +
      (r.pagerDiff ? r.pagerDiff.map((p) => p.field).join('/') : '-') +
      ' | ' +
      r.rowCountOrig +
      '/' +
      r.rowCountMine +
      ' |',
  );
}
L.push('');
if (differing.length) {
  L.push('## 逐项明细（每类取前 3 条示例）');
  L.push('');
  for (const r of differing.slice(0, 40)) {
    L.push('### ' + r.path);
    if (r.headerDiff.onlyOrig.length || r.headerDiff.onlyMine.length) {
      L.push(
        '- 列：原版缺 ' +
          JSON.stringify(r.headerDiff.onlyOrig) +
          ' / 复刻多 ' +
          JSON.stringify(r.headerDiff.onlyMine),
      );
    }
    if (r.cellDiff.length) {
      L.push(
        '- 值（前 3 条）：' +
          r.cellDiff
            .slice(0, 3)
            .map(
              (c) =>
                '第' +
                c.row +
                '行[' +
                c.label +
                '] 原版=' +
                JSON.stringify(c.orig) +
                ' 复刻=' +
                JSON.stringify(c.mine),
            )
            .join('；'),
      );
    }
    if (r.sortDiff.length) {
      L.push(
        '- 排序（前 3 条）：' +
          r.sortDiff
            .slice(0, 3)
            .map(
              (s) =>
                '[' +
                s.label +
                '] ' +
                s.parts
                  .map(
                    (x) =>
                      x.field +
                      ' 原版=' +
                      JSON.stringify(x.orig) +
                      ' 复刻=' +
                      JSON.stringify(x.mine),
                  )
                  .join('、'),
            )
            .join('；'),
      );
    }
    if (r.expandDiff.countDiff) {
      L.push(
        '- 行展开数量：原版=' +
          r.expandDiff.countOrig +
          ' 复刻=' +
          r.expandDiff.countMine +
          '（aria-label 原版=' +
          JSON.stringify(r.expandDiff.labelDiff.onlyOrig) +
          ' 复刻多=' +
          JSON.stringify(r.expandDiff.labelDiff.onlyMine) +
          '）',
      );
    }
    if (r.cellLinkDiff.length) {
      L.push(
        '- 首行单元格可点性（判据 a|button）：' +
          r.cellLinkDiff
            .slice(0, 3)
            .map(
              (c) =>
                '[' +
                c.label +
                '] 原版=' +
                c.orig +
                ' 复刻=' +
                c.mine +
                '（原版文本=' +
                JSON.stringify(c.origText) +
                '）',
            )
            .join('；'),
      );
    }
    if (r.actionDiff.length) {
      L.push(
        '- 行内动作（前 2 条）：' +
          r.actionDiff
            .slice(0, 2)
            .map(
              (a) =>
                '第' +
                a.row +
                '行 原版=' +
                JSON.stringify(a.orig) +
                ' 复刻=' +
                JSON.stringify(a.mine),
            )
            .join('；'),
      );
    }
    if (r.pagerDiff) {
      L.push(
        '- 分页：' +
          r.pagerDiff
            .map(
              (p) =>
                p.field +
                ' 原版=' +
                JSON.stringify(p.orig) +
                ' 复刻=' +
                JSON.stringify(p.mine),
            )
            .join('；'),
      );
    }
    if (r.pagerTextDiff) {
      L.push(
        '- 分页文案：原版=' +
          JSON.stringify(r.pagerTextDiff.orig) +
          ' / 复刻=' +
          JSON.stringify(r.pagerTextDiff.mine),
      );
    }
    L.push('');
  }
}
L.push('## 首屏数据行未落定（需复核后再判行数，E10 / E11）');
L.push('');
const unverified = rows.filter(
  (r) => r.rowWait?.orig?.timedOut || r.rowWait?.mine?.timedOut,
);
if (!unverified.length) L.push('- 无');
for (const r of unverified) {
  L.push(
    '- ' +
      r.path +
      '：原版 rows=' +
      (r.rowWait?.orig?.rows ?? '-') +
      (r.rowWait?.orig?.timedOut ? '（超时）' : '') +
      ' / 复刻 rows=' +
      (r.rowWait?.mine?.rows ?? '-') +
      (r.rowWait?.mine?.timedOut ? '（超时）' : '') +
      '；两侧 rowCount=' +
      r.rowCountOrig +
      '/' +
      r.rowCountMine,
  );
}
L.push('');
L.push('## 仅原版有（复刻缺路由）');
L.push('');
for (const p of onlyOrig) L.push('- ' + p);
L.push('');
L.push('## 仅复刻有（原版缺路由）');
L.push('');
for (const p of onlyMine) L.push('- ' + p);
L.push('');

if (MD) {
  writeFileSync(MD, L.join('\n'));
  console.log('已写出 ' + MD);
}
console.log(JSON.stringify({ totals: report.totals, reasonCount }, null, 1));
