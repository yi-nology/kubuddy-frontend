#!/usr/bin/env node
/**
 * KuBuddy —— 逐页逐按钮点击结果比对（原版 ↔ 复刻）。
 *
 * 输入：kb_click_probe.mjs 产出的两份 json。
 * 判据（按页面）：
 *   · 页面能否打开（fatal）；
 *   · 按钮集合：仅原版有 / 仅复刻有（图标按钮单独计数，不逐 label 比）；
 *   · 同名按钮的**点击结果类型**（overlay / navigate / toast / noop）是否一致；
 *   · 弹窗标题是否一致；
 *   · 复刻侧新增的 console error / 4xx·5xx（原版侧没有的）。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const A = readFileSync(arg('orig', ''), 'utf8');
const B = readFileSync(arg('mine', ''), 'utf8');
const orig = JSON.parse(A);
const mine = JSON.parse(B);
const MD = arg('md', 'click-diff.md');
const JSONOUT = arg('json', 'click-diff.json');

const brand = (s) =>
  (s || '').replace(/[Kk]uboard/g, 'KuBuddy').replace(/KUBOARD/g, 'KUBUDDY');
const norm = (s) => brand((s || '').replace(/\s+/g, ' ').trim());
const isIcon = (l) => /^icon:/.test(l || '') || l === '';
const byPath = (j) => Object.fromEntries(j.pages.map((p) => [p.path, p]));

const O = byPath(orig);
const M = byPath(mine);
const paths = [...new Set([...Object.keys(O), ...Object.keys(M)])].sort();

const diffs = [];
for (const path of paths) {
  const o = O[path];
  const m = M[path];
  const d = { path, kinds: [] };
  if (!o) {
    d.kinds.push('page-only-mine');
    diffs.push(d);
    continue;
  }
  if (!m) {
    d.kinds.push('page-only-orig');
    diffs.push(d);
    continue;
  }
  if (o.fatal || m.fatal) {
    d.kinds.push('open-fail');
    d.origFatal = o.fatal;
    d.mineFatal = m.fatal;
    diffs.push(d);
    continue;
  }
  const oNames = new Set(
    (o.buttons || []).map((b) => norm(b.label)).filter((x) => !isIcon(x)),
  );
  const mNames = new Set(
    (m.buttons || []).map((b) => norm(b.label)).filter((x) => !isIcon(x)),
  );
  d.onlyOrig = [...oNames].filter((x) => !mNames.has(x));
  d.onlyMine = [...mNames].filter((x) => !oNames.has(x));
  d.iconCount = {
    orig: (o.buttons || []).filter((b) => isIcon(b.label)).length,
    mine: (m.buttons || []).filter((b) => isIcon(b.label)).length,
  };
  d.buttonCount = { orig: o.buttonCount, mine: m.buttonCount };
  d.resultMismatch = [];
  const oMap = new Map((o.buttons || []).map((b) => [norm(b.label), b]));
  for (const mb of m.buttons || []) {
    const lbl = norm(mb.label);
    const ob = oMap.get(lbl);
    if (!ob) continue;
    const or = ob.result || 'none';
    const mr = mb.result || 'none';
    if (or !== mr)
      d.resultMismatch.push({
        label: lbl,
        orig: or,
        mine: mr,
        origDialog: ob.dialogTitle,
        mineDialog: mb.dialogTitle,
      });
    else if (or === 'overlay' && norm(ob.dialogTitle) !== norm(mb.dialogTitle))
      d.resultMismatch.push({
        label: lbl,
        orig: 'overlay:' + norm(ob.dialogTitle),
        mine: 'overlay:' + norm(mb.dialogTitle),
      });
  }
  d.mineErrors = (m.buttons || []).flatMap((b) =>
    (b.errors || []).map((e) => b.label + ' → ' + e),
  );
  d.origErrors = (o.buttons || []).flatMap((b) =>
    (b.errors || []).map((e) => b.label + ' → ' + e),
  );
  d.mineNet = (m.buttons || []).flatMap((b) =>
    (b.netFails || []).map((e) => b.label + ' → ' + e),
  );
  d.origNet = (o.buttons || []).flatMap((b) =>
    (b.netFails || []).map((e) => b.label + ' → ' + e),
  );
  const newErr = d.mineErrors.filter((e) => !d.origErrors.includes(e));
  const newNet = d.mineNet.filter((e) => !d.origNet.includes(e));
  if (d.onlyOrig.length) d.kinds.push('btn-only-orig');
  if (d.onlyMine.length) d.kinds.push('btn-only-mine');
  if (d.resultMismatch.length) d.kinds.push('result-diff');
  if (newErr.length) d.kinds.push('new-console-error');
  if (newNet.length) d.kinds.push('new-http-error');
  d.newErr = newErr;
  d.newNet = newNet;
  if (d.kinds.length) diffs.push(d);
}

const md = [];
md.push('# 逐页逐按钮点击对拍（43 环境）', '');
md.push(
  '| 侧 | 入口 |',
  '| --- | --- |',
  '| 原版 | ' + orig.base + ' |',
  '| 复刻 | ' + mine.base + ' |',
  '',
);
md.push(
  '- 原版页数：' + orig.pages.length + '，复刻页数：' + mine.pages.length,
);
md.push('- 有差异页数：' + diffs.length, '');
for (const d of diffs) {
  md.push('## ' + d.path + ' — ' + d.kinds.join(', '));
  if (d.origFatal || d.mineFatal)
    md.push(
      '- fatal: orig=' +
        (d.origFatal || '-') +
        ' / mine=' +
        (d.mineFatal || '-'),
    );
  if (d.buttonCount)
    md.push(
      '- 控件数：orig ' + d.buttonCount.orig + ' / mine ' + d.buttonCount.mine,
    );
  if (d.onlyOrig?.length) md.push('- 仅原版有：' + d.onlyOrig.join('、'));
  if (d.onlyMine?.length) md.push('- 仅复刻有：' + d.onlyMine.join('、'));
  if (d.resultMismatch?.length)
    for (const r of d.resultMismatch)
      md.push(
        '  - 「' +
          r.label +
          '」原版=' +
          r.orig +
          (r.origDialog ? '(' + r.origDialog + ')' : '') +
          ' 复刻=' +
          r.mine +
          (r.mineDialog ? '(' + r.mineDialog + ')' : ''),
      );
  if (d.newErr?.length)
    for (const e of d.newErr) md.push('  - 复刻新增控制台错误：' + e);
  if (d.newNet?.length)
    for (const e of d.newNet) md.push('  - 复刻新增 HTTP 错误：' + e);
  md.push('');
}
writeFileSync(MD, md.join('\n'));
writeFileSync(
  JSONOUT,
  JSON.stringify(
    {
      diffs,
      totals: {
        orig: orig.pages.length,
        mine: mine.pages.length,
        diffPages: diffs.length,
      },
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify(
    { md: MD, json: JSONOUT, diffPages: diffs.length, pages: paths.length },
    null,
    2,
  ),
);
