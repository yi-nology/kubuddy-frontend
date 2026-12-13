#!/usr/bin/env node
/**
 * 差报口径运行器（2026-12-13 冻结）—— **差异计数的唯一入口**。
 *
 * 背景：r10 与 r13 的差报工具/schema 互不兼容 ⇒ 两批计数无法相减。本文件把
 *       差报口径**显式化、版本化**，并在同一次采集的数据上同时给出两套计数。
 *
 * 两套口径（口径真相源 = 本文件 + 各自的工具文件）：
 *
 *   KB-CAL-1「逐页语义指纹差 v4」
 *     工具   : tools/kb_ab_diff.mjs（仓内已跟踪，本批**未改动**）
 *     输入   : r10 schema（pages 为 dict，按 path 主键）
 *     规则   : 品牌归一（Kuboard/KuBuddy ⇒ BRAND）；按**表头标签**建列索引；
 *              逐行比值（按标签对齐，前 N 行）；行内动作**逐个元素**比标签；
 *              分页比**数值**（total / pageSize / 档位）不比文案；
 *              工具栏按钮 / 页签 / 表单标签 / 空态 / 展开数 / 首行可点性 / 排序控件 按集合比。
 *              逐页差异类型（reason）= header, sort, expand, cellLink, cells,
 *              actions, pager, pagerText, toolbar, tabs, labels, empty, rowCount；
 *              reason 数 = 0 ⇒ identical，> 0 ⇒ pagesWithDiff。
 *     可比性: 与 r9（37/49）、r10（63/23）**同工具同 schema ⇒ 直接可比**。
 *
 *   KB-CAL-2「结构集合差 v1」
 *     工具   : tools/kb_diff_pages_v1.cjs（本批从并行会话的未跟踪脚本**冻结入库**，
 *              正文逻辑逐字未改，只加口径说明头 + --key 主键开关）
 *     输入   : r13 schema（pages 为 list）
 *     规则   : 品牌归一 + 活数据剔除（纯数字 / ≥2 位数字串 / 时间戳 / 长 id / http 链接）；
 *              表头 th / 按钮 / 页签 / 标签 / placeholder 五个集合的「仅原版有 + 仅复刻有」
 *              条数求和 = 该页 score；score=0 ⇒ identical，>0 ⇒ pagesWithDiff。
 *              主键：默认 **path**（逻辑路径）；--key url 为 r13 原口径。
 *     可比性: 与 r13 **同工具**，但 r13 原文面用的是 --key url 且其自身快照
 *              （ab-r13-*.json）与它自己的差报产物（ab-diff-r13.json）**对不上**
 *              （url 键 81/70、path 键 14/72、原文面 82/71）⇒ r13 的 11/71
 *              只能作**弱参考**，本批以 path 键基线为准。
 *
 * 用法:
 *   node tools/kb_diff_caliber.mjs  *     --orig  <r10-schema.json> --mine <r10-schema.json>  *     --orig-struct <r13-schema.json> --mine-struct <r13-schema.json>  *     [--md out.md] [--json out.json]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const ORIG = arg('orig', '');
const MINE = arg('mine', '');
const ORIG_STRUCT = arg('orig-struct', '');
const MINE_STRUCT = arg('mine-struct', '');
const MD = arg('md', '');
const JSON_OUT = arg('json', '');

function sha256(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}

const CAL1_TOOL = resolve(HERE, 'kb_ab_diff.mjs');
const CAL2_TOOL = resolve(HERE, 'kb_diff_pages_v1.cjs');

/** 跑一个差报工具，返回它写出的 JSON。 */
function runTool(cmd, args) {
  const out = execFileSync('node', [cmd, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out);
}

// KB-CAL-1（kb_ab_diff.mjs）：--json 直接落盘 ⇒ 读文件。
const cal1Tmp = `/tmp/kb-cal1-${process.pid}.json`;
execFileSync(
  'node',
  [CAL1_TOOL, '--orig', ORIG, '--mine', MINE, '--json', cal1Tmp],
  {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  },
);
const cal1 = JSON.parse(readFileSync(cal1Tmp, 'utf8'));

// KB-CAL-2（kb_diff_pages_v1.cjs）：第 3 个位置参数是输出文件 ⇒ 读文件。
const cal2Tmp = `/tmp/kb-cal2-${process.pid}.json`;
execFileSync('node', [CAL2_TOOL, ORIG_STRUCT, MINE_STRUCT, cal2Tmp], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const cal2 = JSON.parse(readFileSync(cal2Tmp, 'utf8'));
unlinkSync(cal1Tmp);
unlinkSync(cal2Tmp);

const report = {
  caliber: {
    id: 'KB-DIFF-CALIBER/2026-12-13',
    frozenAt: new Date().toISOString(),
    calibers: [
      {
        id: 'KB-CAL-1',
        name: '逐页语义指纹差 v4',
        tool: 'tools/kb_ab_diff.mjs',
        toolSha256: sha256(CAL1_TOOL),
        inputSchema: 'r10(dict, 主键=path)',
        rules:
          '品牌归一；按表头标签建列索引；逐行按标签比值；行内动作逐元素比；分页比数值；' +
          '工具栏/页签/表单标签/空态/展开数/首行可点性/排序控件按集合比；13 类 reason 计数=0 即 identical。',
        comparableWith: [
          'r9（identical 37 / pagesWithDiff 49）—— 同工具同 schema，直接可比',
          'r10（identical 63 / pagesWithDiff 23）—— 同工具同 schema，直接可比',
        ],
      },
      {
        id: 'KB-CAL-2',
        name: '结构集合差 v1',
        tool: 'tools/kb_diff_pages_v1.cjs',
        toolSha256: sha256(CAL2_TOOL),
        inputSchema: 'r13(list, 主键=path；--key url 可切回 r13 原口径)',
        rules:
          '品牌归一 + 活数据剔除；表头/按钮/页签/标签/placeholder 五集合的「仅原版有+仅复刻有」条数求和=该页 score；score=0 即 identical。',
        comparableWith: [
          'r13（原文面 identical 11 / pagesWithDiff 71）—— **弱参考**：同工具但主键不同，' +
            '且 r13 的差报产物与其自身快照对不上（详见 report §8.2）',
        ],
      },
    ],
  },
  counts: {
    'KB-CAL-1': {
      origPages: cal1.totals.origPages,
      minePages: cal1.totals.minePages,
      common: cal1.totals.common,
      identical: cal1.totals.pagesIdentical,
      pagesWithDiff: cal1.totals.pagesWithDiff,
      onlyOrig: cal1.totals.onlyOrig,
      onlyMine: cal1.totals.onlyMine,
      reasonCount: cal1.reasonCount,
    },
    'KB-CAL-2': {
      key: cal2.key,
      origPages: cal2.summary.origPages,
      minePages: cal2.summary.minePages,
      common: cal2.summary.common,
      identical: cal2.summary.identical,
      pagesWithDiff: cal2.summary.pagesWithDiff,
      onlyOrigRoutes: cal2.summary.onlyOrigRoutes,
      onlyMineRoutes: cal2.summary.onlyMineRoutes,
    },
  },
  detail: { cal1, cal2 },
};

if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));

const L = [];
L.push('# 差异计数（口径 KB-DIFF-CALIBER/2026-12-13）', '');
L.push(
  '| 口径 | 名称 | origPages | minePages | common | identical | pagesWithDiff |',
);
L.push('| --- | --- | --- | --- | --- | --- | --- |');
const c1 = report.counts['KB-CAL-1'];
const c2 = report.counts['KB-CAL-2'];
L.push(
  `| KB-CAL-1 | 逐页语义指纹差 v4 | ${c1.origPages} | ${c1.minePages} | ${c1.common} | **${c1.identical}** | **${c1.pagesWithDiff}** |`,
);
L.push(
  `| KB-CAL-2 | 结构集合差 v1 | ${c2.origPages} | ${c2.minePages} | ${c2.common} | ${c2.identical} | ${c2.pagesWithDiff} |`,
);
L.push('', 'KB-CAL-1 差异类型分布（按受影响页数）：', '');
L.push('| 类型 | 页数 |', '| --- | --- |');
for (const [k, v] of Object.entries(c1.reasonCount).sort((a, b) => b[1] - a[1]))
  L.push('| ' + k + ' | ' + v + ' |');
L.push('', '口径工具指纹：', '');
for (const c of report.caliber.calibers)
  L.push(`- ${c.id} ${c.name}：` + c.tool + ' @ sha256:' + c.toolSha256);
if (MD) writeFileSync(MD, L.join('\n'));

console.log(JSON.stringify(report.counts, null, 1));
