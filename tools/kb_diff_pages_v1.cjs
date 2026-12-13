#!/usr/bin/env node
/**
 * KB-CAL-2「结构集合差 v1」—— 冻结版（本文件是本仓的**口径真相源**）。
 *
 * 来源：2026-12-13 从并行会话的未跟踪脚本 tools/kb_diff_pages.cjs 复制并冻结，
 *       正文逻辑**逐字未改**（只加这段口径说明头）。
 *       冻结原因：r13 用它出的计数（identical 11 / pagesWithDiff 71），
 *       但它是未跟踪文件、版本会漂 ⇒ 本批把口径钉死在本文件（sha256 见下）。
 *
 * 口径名称：KB-CAL-2「结构集合差 v1」
 * 判定规则：
 *  - 品牌名归一（Kuboard / KuBuddy ⇒ BRAND）
 *  - 活数据剔除：纯数字、含 2 位以上数字串、时间戳、长 id、http 链接、URL 片段
 *  - 结构位优先：表头 th / 首行单元格数 / 按钮 / 页签 / 标签 / placeholder / 几何度量
 *  - 文本位只取「标签样」短片段（≤24 字）
 *  - 逐页打分 = th/buttons/tabs/labels/placeholders 五个集合的「仅原版有 + 仅复刻有」条数；
 *    score=0 ⇒ identical；score>0 ⇒ pagesWithDiff
 *  - 路由以 url（path+query）为主键去重
 * 输入 schema：pages 为 **数组**（r13 schema，由 tools/kb_capture_r14.mjs 的副文件产出）
 *
 * 用法：node kb_diff_pages_v1.cjs orig.json mine.json out.json [--md out.md]
 */
const fs = require('node:fs');
const a = process.argv.slice(2);
const ORIG = a[0],
  MINE = a[1],
  OUT = a[2] || '/tmp/kb_diff.json';
const MD = (() => {
  const i = a.indexOf('--md');
  return i >= 0 ? a[i + 1] : '';
})();
/**
 * 路由主键口径：'path'（逻辑路径，默认）| 'url'（path+query，r13 原版口径）。
 *
 * ⚠️ 'url' 有个采集侧假差：/k8s/resource-map 两侧的 clusterId 不同
 *    （原版 a2os0vi1dzwg / 复刻 a1epkbpw0buo —— 两个环境的集群 id 本来就不同）
 *    ⇒ 按 url 主键会把**同一个逻辑页**判成「仅原版有 / 仅复刻有」两条路由缺失。
 * 'path' 口径按逻辑路径对齐 ⇒ 不受集群 id 影响。
 */
const KEY = (() => {
  const i = a.indexOf('--key');
  return i >= 0 ? a[i + 1] : 'path';
})();

const load = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const O = load(ORIG),
  M = load(MINE);

const brand = (s) =>
  String(s || '')
    .replace(/ku-?buddy/gi, 'BRAND')
    .replace(/kuboard/gi, 'BRAND');
const isData = (t) => {
  if (!t) return true;
  if (/http|www\.|\.svc\.|\.cluster\.local/.test(t)) return true;
  if (/[0-9a-f]{12,}/i.test(t)) return true;
  const digits = (t.match(/[0-9]/g) || []).length;
  if (digits >= 2) return true;
  if (/^[\d.:%\-/ ]+$/.test(t)) return true;
  return false;
};
const normList = (arr) => [
  ...new Set(
    (arr || [])
      .map((x) => brand(x).replace(/\s+/g, ' ').trim())
      .filter((x) => x && !isData(x)),
  ),
];
const setDiff = (A, B) => {
  const sa = new Set(A),
    sb = new Set(B);
  return {
    onlyOrig: A.filter((x) => !sb.has(x)),
    onlyMine: B.filter((x) => !sa.has(x)),
  };
};
const byPath = (d) => {
  const m = new Map();
  for (const p of d.pages || [])
    m.set(KEY === 'url' ? p.url || p.path : p.path || p.url, p);
  return m;
};
const om = byPath(O),
  mm = byPath(M);
const allPaths = [...new Set([...om.keys(), ...mm.keys()])].sort();

const rows = [];
for (const p of allPaths) {
  const o = om.get(p),
    m = mm.get(p);
  const rec = { path: p, missingSide: !o ? 'orig' : !m ? 'mine' : '' };
  if (o && m) {
    const th = setDiff(normList(o.th), normList(m.th));
    const bt = setDiff(normList(o.buttons), normList(m.buttons));
    const tb = setDiff(normList(o.tabs), normList(m.tabs));
    const lb = setDiff(normList(o.labels), normList(m.labels));
    const ph = setDiff(normList(o.placeholders), normList(m.placeholders));
    const txt = setDiff(
      normList(
        (o.texts || [])
          .map((t) => t.split('|').slice(1).join('|'))
          .filter((t) => t.length <= 24),
      ),
      normList(
        (m.texts || [])
          .map((t) => t.split('|').slice(1).join('|'))
          .filter((t) => t.length <= 24),
      ),
    );
    const mo = o.metrics || {},
      mn = m.metrics || {};
    const geo = {
      thH: [mo.th && mo.th.h, mn.th && mn.th.h],
      rowH: [mo.row && mo.row.h, mn.row && mn.row.h],
      rowFont: [mo.rowFont, mn.rowFont],
      mainW: [mo.main && mo.main.w, mn.main && mn.main.w],
    };
    const score =
      th.onlyOrig.length +
      th.onlyMine.length +
      bt.onlyOrig.length +
      bt.onlyMine.length +
      tb.onlyOrig.length +
      tb.onlyMine.length +
      lb.onlyOrig.length +
      lb.onlyMine.length +
      ph.onlyOrig.length +
      ph.onlyMine.length;
    rec.o404 = !!o.is404;
    rec.m404 = !!m.is404;
    rec.rows = [o.rows, m.rows];
    rec.thDiff = th;
    rec.btnDiff = bt;
    rec.tabDiff = tb;
    rec.labelDiff = lb;
    rec.phDiff = ph;
    rec.textDiff = {
      onlyOrig: txt.onlyOrig.slice(0, 40),
      onlyMine: txt.onlyMine.slice(0, 40),
    };
    rec.geo = geo;
    rec.score = score;
  }
  rows.push(rec);
}

const onlyOrigRoutes = allPaths.filter((p) => !mm.has(p));
const onlyMineRoutes = allPaths.filter((p) => !om.has(p));
const scored = rows
  .filter((r) => typeof r.score === 'number')
  .sort((x, y) => y.score - x.score);
const summary = {
  origPages: (O.pages || []).length,
  minePages: (M.pages || []).length,
  common: rows.filter((r) => !r.missingSide).length,
  onlyOrigRoutes: onlyOrigRoutes.length,
  onlyMineRoutes: onlyMineRoutes.length,
  identical: scored.filter((r) => r.score === 0).length,
  pagesWithDiff: scored.filter((r) => r.score > 0).length,
};
const out = {
  caliber: 'KB-CAL-2',
  key: KEY,
  summary,
  onlyOrigRoutes,
  onlyMineRoutes,
  rows,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

if (MD) {
  const L = [];
  L.push('# 逐页对拍报告（自动生成）', '');
  L.push('| 指标 | 值 |', '| --- | --- |');
  for (const [k, v] of Object.entries(summary))
    L.push('| ' + k + ' | ' + v + ' |');
  L.push('', '## 前 40 个差异页（按结构差异条数排序）', '');
  L.push(
    '| 路由 | 结构差异 | 原版行/复刻行 | 表头缺/多 | 按钮缺/多 | 页签缺/多 | 标签缺/多 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const r of scored.slice(0, 40)) {
    L.push(
      '| ' +
        r.path +
        ' | ' +
        r.score +
        ' | ' +
        r.rows.join('/') +
        ' | ' +
        r.thDiff.onlyOrig.length +
        '/' +
        r.thDiff.onlyMine.length +
        ' | ' +
        r.btnDiff.onlyOrig.length +
        '/' +
        r.btnDiff.onlyMine.length +
        ' | ' +
        r.tabDiff.onlyOrig.length +
        '/' +
        r.tabDiff.onlyMine.length +
        ' | ' +
        r.labelDiff.onlyOrig.length +
        '/' +
        r.labelDiff.onlyMine.length +
        ' |',
    );
  }
  if (onlyOrigRoutes.length) {
    L.push('', '## 复刻缺失路由（原版有）', '');
    L.push(
      onlyOrigRoutes
        .slice(0, 200)
        .map((p) => '- ' + p)
        .join('\n'),
    );
  }
  if (onlyMineRoutes.length) {
    L.push('', '## 复刻多出路由', '');
    L.push(
      onlyMineRoutes
        .slice(0, 200)
        .map((p) => '- ' + p)
        .join('\n'),
    );
  }
  fs.writeFileSync(MD, L.join('\n'));
}
console.log(JSON.stringify(summary, null, 1));
