#!/usr/bin/env node
/**
 * KuBuddy —— 交互级 A/B 差异比对（kb_ia_capture.mjs 的输出 → 差异台账）。
 *
 * 用法:
 *   node tools/kb_ia_diff.mjs --orig /tmp/ia-orig.json --mine /tmp/ia-mine.json \
 *     --md /tmp/ia-diff.md --json /tmp/ia-diff.json
 */
import { readFileSync, writeFileSync } from 'node:fs';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 1 ? process.argv[i + 1] : def;
}

const ORIG = arg('orig', '/tmp/ia-orig.json');
const MINE = arg('mine', '/tmp/ia-mine.json');
const MD = arg('md', '');
const JSON_OUT = arg('json', '');

const O = JSON.parse(readFileSync(ORIG, 'utf8'));
const M = JSON.parse(readFileSync(MINE, 'utf8'));

const byPath = (d) => new Map((d.pages || []).map((p) => [p.path, p]));
const om = byPath(O);
const mm = byPath(M);

const setDiff = (a = [], b = []) => {
  const sb = new Set(b);
  const sa = new Set(a);
  return {
    onlyOrig: a.filter((x) => !sb.has(x)),
    onlyMine: b.filter((x) => !sa.has(x)),
  };
};

const uniq = (arr) => [...new Set(arr)];

const findings = [];
const pagesOut = [];

for (const [path, op] of om) {
  const mp = mm.get(path);
  if (!mp) {
    findings.push({
      page: path,
      kind: 'page-missing-on-mine',
      detail: '复刻侧未采到该页',
    });
    continue;
  }
  const pageFindings = [];

  // ---- 基础态 ----
  for (const key of ['headers', 'toolbar', 'filter', 'empty', 'pageButtons']) {
    const d = setDiff(uniq(op.base?.[key] || []), uniq(mp.base?.[key] || []));
    if (d.onlyOrig.length || d.onlyMine.length) {
      pageFindings.push({
        kind: 'base:' + key,
        onlyOrig: d.onlyOrig,
        onlyMine: d.onlyMine,
      });
    }
  }
  if ((op.base?.rows ?? 0) !== (mp.base?.rows ?? 0)) {
    pageFindings.push({
      kind: 'base:rows',
      onlyOrig: [String(op.base?.rows)],
      onlyMine: [String(mp.base?.rows)],
    });
  }
  if ((op.base?.pager || '') !== (mp.base?.pager || '')) {
    pageFindings.push({
      kind: 'base:pager',
      onlyOrig: [op.base?.pager || ''],
      onlyMine: [mp.base?.pager || ''],
    });
  }

  // ---- 逐动作 ----
  const oa = new Map((op.actions || []).map((a) => [a.id, a]));
  const ma = new Map((mp.actions || []).map((a) => [a.id, a]));
  for (const [id, origAction] of oa) {
    const mineAction = ma.get(id);
    if (!mineAction) {
      pageFindings.push({
        kind: 'action-missing',
        action: id,
        detail: '复刻侧未执行该动作',
      });
      continue;
    }
    const origSkipped = origAction.skipped ? origAction.skipped : '';
    const mineSkipped = mineAction.skipped ? mineAction.skipped : '';
    if (origSkipped !== mineSkipped) {
      pageFindings.push({
        kind: 'action-availability',
        action: id,
        detail: `原版${origSkipped ? '：' + origSkipped : '可执行'} / 复刻${mineSkipped ? '：' + mineSkipped : '可执行'}`,
      });
    }
    const od = origAction.after?.dialogs || [];
    const md = mineAction.after?.dialogs || [];
    if (od.length !== md.length) {
      pageFindings.push({
        kind: 'dialog-count',
        action: id,
        detail: `原版 ${od.length} 个弹窗 / 复刻 ${md.length} 个`,
      });
    }
    const on = od[0] || {};
    const mn = md[0] || {};
    for (const key of ['title', 'fields', 'buttons']) {
      const d = setDiff(uniq(on[key] || []), uniq(mn[key] || []));
      if (d.onlyOrig.length || d.onlyMine.length) {
        pageFindings.push({
          kind: 'dialog:' + key,
          action: id,
          onlyOrig: d.onlyOrig,
          onlyMine: d.onlyMine,
        });
      }
    }
    if (JSON.stringify(on.body || []) !== JSON.stringify(mn.body || [])) {
      const d = setDiff(uniq(on.body || []), uniq(mn.body || []));
      if (d.onlyOrig.length || d.onlyMine.length) {
        pageFindings.push({
          kind: 'dialog:body',
          action: id,
          onlyOrig: d.onlyOrig,
          onlyMine: d.onlyMine,
        });
      }
    }
    // 入口按钮逐个比对
    const oe = origAction.after?.entries || [];
    const me = mineAction.after?.entries || [];
    const oByBtn = new Map(oe.map((x) => [x.button, x]));
    const mByBtn = new Map(me.map((x) => [x.button, x]));
    for (const [btn, ox] of oByBtn) {
      const mx = mByBtn.get(btn);
      if (!mx) {
        pageFindings.push({
          kind: 'entry-missing',
          action: id,
          detail: '复刻侧无「' + btn + '」入口',
          onlyOrig: [btn],
        });
        continue;
      }
      const odl = (ox.dialogs || [])[0] || {};
      const mdl = (mx.dialogs || [])[0] || {};
      if ((ox.dialogs || []).length !== (mx.dialogs || []).length) {
        pageFindings.push({
          kind: 'entry-dialog-count',
          action: id,
          detail:
            '「' +
            btn +
            '」原版 ' +
            (ox.dialogs || []).length +
            ' 个弹窗 / 复刻 ' +
            (mx.dialogs || []).length +
            ' 个',
        });
      }
      const titleDiff = setDiff(
        uniq(odl.title ? [odl.title] : []),
        uniq(mdl.title ? [mdl.title] : []),
      );
      if (titleDiff.onlyOrig.length || titleDiff.onlyMine.length) {
        pageFindings.push({
          kind: 'entry-dialog-title',
          action: id,
          detail: '入口「' + btn + '」',
          onlyOrig: titleDiff.onlyOrig,
          onlyMine: titleDiff.onlyMine,
        });
      }
      const fieldDiff = setDiff(uniq(odl.fields || []), uniq(mdl.fields || []));
      if (fieldDiff.onlyOrig.length || fieldDiff.onlyMine.length) {
        pageFindings.push({
          kind: 'entry-dialog-fields',
          action: id,
          detail: '入口「' + btn + '」',
          onlyOrig: fieldDiff.onlyOrig,
          onlyMine: fieldDiff.onlyMine,
        });
      }
      const buttonDiff = setDiff(
        uniq(odl.buttons || []),
        uniq(mdl.buttons || []),
      );
      if (buttonDiff.onlyOrig.length || buttonDiff.onlyMine.length) {
        pageFindings.push({
          kind: 'entry-dialog-buttons',
          action: id,
          detail: '入口「' + btn + '」',
          onlyOrig: buttonDiff.onlyOrig,
          onlyMine: buttonDiff.onlyMine,
        });
      }
      const colDiff2 = setDiff(uniq(ox.columns || []), uniq(mx.columns || []));
      if (colDiff2.onlyOrig.length || colDiff2.onlyMine.length) {
        pageFindings.push({
          kind: 'entry-columns',
          action: id,
          detail: '入口「' + btn + '」',
          onlyOrig: colDiff2.onlyOrig,
          onlyMine: colDiff2.onlyMine,
        });
      }
    }
    for (const btn of mByBtn.keys()) {
      if (!oByBtn.has(btn)) {
        pageFindings.push({
          kind: 'entry-extra',
          action: id,
          detail: '复刻侧多出「' + btn + '」入口',
          onlyMine: [btn],
        });
      }
    }
    const colDiff = setDiff(
      uniq(origAction.after?.columns || []),
      uniq(mineAction.after?.columns || []),
    );
    if (colDiff.onlyOrig.length || colDiff.onlyMine.length) {
      pageFindings.push({
        kind: 'columns',
        action: id,
        onlyOrig: colDiff.onlyOrig,
        onlyMine: colDiff.onlyMine,
      });
    }
    const reqDiff = setDiff(
      uniq(origAction.requests || []),
      uniq(mineAction.requests || []),
    );
    if (reqDiff.onlyOrig.length || reqDiff.onlyMine.length) {
      pageFindings.push({
        kind: 'requests',
        action: id,
        onlyOrig: reqDiff.onlyOrig,
        onlyMine: reqDiff.onlyMine,
      });
    }
    const toastDiff = setDiff(
      uniq(origAction.toast || []),
      uniq(mineAction.toast || []),
    );
    if (toastDiff.onlyOrig.length || toastDiff.onlyMine.length) {
      pageFindings.push({
        kind: 'toast',
        action: id,
        onlyOrig: toastDiff.onlyOrig,
        onlyMine: toastDiff.onlyMine,
      });
    }
  }

  pagesOut.push({
    page: path,
    findings: pageFindings,
    actions: {
      orig: Object.fromEntries(
        (op.actions || []).map((a) => [
          a.id,
          a.skipped ? 'skip:' + a.skipped : 'ok',
        ]),
      ),
      mine: Object.fromEntries(
        (mp.actions || []).map((a) => [
          a.id,
          a.skipped ? 'skip:' + a.skipped : 'ok',
        ]),
      ),
    },
  });
  for (const f of pageFindings) findings.push({ page: path, ...f });
}

// ---- 覆盖矩阵 ----
const matrix = [];
for (const [path, op] of om) {
  const mp = mm.get(path);
  for (const a of op.actions || []) {
    const b = mp?.actions?.find((x) => x.id === a.id);
    matrix.push({
      page: path,
      action: a.id,
      orig: a.skipped ? 'skip' : 'ok',
      mine: b ? (b.skipped ? 'skip' : 'ok') : 'missing',
    });
  }
}

const summary = {
  pages: pagesOut.length,
  findings: findings.length,
  byKind: findings.reduce((acc, f) => {
    acc[f.kind] = (acc[f.kind] || 0) + 1;
    return acc;
  }, {}),
};

if (JSON_OUT)
  writeFileSync(
    JSON_OUT,
    JSON.stringify({ summary, findings, pages: pagesOut, matrix }, null, 2),
  );

if (MD) {
  const lines = [];
  lines.push('# 交互级 A/B 差异台账（首轮试点）');
  lines.push('');
  lines.push(`- 原版采集：${O.base}（${O.generatedAt}）`);
  lines.push(`- 复刻采集：${M.base}（${M.generatedAt}）`);
  lines.push(
    `- 覆盖页面：${summary.pages} 页 ｜ 差异条目：${summary.findings} 条`,
  );
  lines.push('');
  lines.push('## 差异分类计数');
  lines.push('');
  lines.push('| 类别 | 条数 |');
  lines.push('|---|---|');
  for (const [k, v] of Object.entries(summary.byKind).sort(
    (a, b) => b[1] - a[1],
  )) {
    lines.push(`| ${k} | ${v} |`);
  }
  lines.push('');
  lines.push('## 逐页差异');
  lines.push('');
  for (const p of pagesOut) {
    lines.push(`### ${p.page}`);
    lines.push('');
    if (!p.findings.length) {
      lines.push('- ✅ 交互层无差异');
      lines.push('');
      continue;
    }
    lines.push('| 类别 | 动作 | 原版 | 复刻 |');
    lines.push('|---|---|---|---|');
    for (const f of p.findings) {
      const o = (f.onlyOrig || []).join(' / ');
      const m = (f.onlyMine || []).join(' / ');
      lines.push(
        `| ${f.kind} | ${f.action || '-'} | ${o || f.detail || '-'} | ${m || '-'} |`,
      );
    }
    lines.push('');
  }
  lines.push('## 交互覆盖矩阵（orig / mine）');
  lines.push('');
  lines.push('| 页面 | 动作 | 原版 | 复刻 |');
  lines.push('|---|---|---|---|');
  for (const m of matrix) {
    lines.push(`| ${m.page} | ${m.action} | ${m.orig} | ${m.mine} |`);
  }
  writeFileSync(MD, lines.join('\n'));
}

console.log(JSON.stringify(summary, null, 2));
